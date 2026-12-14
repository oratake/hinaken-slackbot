import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  UserBalanceRepository,
  ChinchiroHistoryRepository,
  ChinchiroOmikujiRepository,
  ChinchiroJackpotRepository,
  BlackjackGameRepository,
  DEFAULT_BALANCE,
  jstDate,
} from "@slackbot/db";
import type { DrizzleDB } from "@slackbot/db";
import type { MethodContext } from "../../method.js";
import { chinchiroMethod, evaluateHand } from "./chinchiro.js";
import { BLESSING_GAMES, OMIKUJI, drawOmikuji, offeringFor } from "./chinchiroOmikuji.js";
import { addOffering, contribute, jackpotPayout } from "./chinchiroJackpot.js";
import { setupTestDb, type TestDb } from "../../testing/db.js";

/** Math.random を制御して出目を決定的にする(die = floor(r*6)+1)。 */
function mockDice(...values: number[]) {
  let call = 0;
  vi.spyOn(Math, "random").mockImplementation(() => {
    const die = values[call++];
    if (die === undefined) throw new Error("dice exhausted");
    return (die - 1) / 6;
  });
}

function makeCtx(db: DrizzleDB, postMessage: ReturnType<typeof vi.fn>): MethodContext {
  return {
    event: { type: "message", text: "", user: "U123", channel: "C123" },
    client: { chat: { postMessage } },
    db,
  } as unknown as MethodContext;
}

describe("evaluateHand", () => {
  it.each([
    [[1, 1, 1], "pinzoro", 1],
    [[3, 3, 3], "zorome", 3],
    [[6, 4, 5], "shigoro", 0],
    [[3, 1, 2], "hifumi", 0],
    [[2, 2, 5], "me", 5],
    [[6, 1, 6], "me", 1],
    [[1, 3, 5], "menashi", 0],
  ])("%j → %s", (dice, kind, value) => {
    const h = evaluateHand(dice);
    expect(h.kind).toBe(kind);
    expect(h.value).toBe(value);
  });
});

describe("chinchiroMethod", () => {
  let db: DrizzleDB;
  let sqlite: TestDb["sqlite"];
  let postMessage: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    ({ db, sqlite } = setupTestDb());
    postMessage = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    sqlite.close();
  });

  const lastText = () => (postMessage.mock.calls[0][0] as { text: string }).text;
  const balance = () => new UserBalanceRepository(db).get("U123");
  const history = () => new ChinchiroHistoryRepository(db).listByUser("U123");

  describe("match", () => {
    it("matches bet commands", () => {
      expect(chinchiroMethod.match("チンチロ: $10")).toBe(true);
      expect(chinchiroMethod.match("チンチロ：$ 5")).toBe(true);
      expect(chinchiroMethod.match("チンチロリン: $5")).toBe(true);
      expect(chinchiroMethod.match("チンチロ：おみくじ")).toBe(true);
      expect(chinchiroMethod.match("チンチロリン: 引き直し")).toBe(true);
    });

    it("does not match other inputs", () => {
      expect(chinchiroMethod.match("チンチロ: 10")).toBe(false);
      expect(chinchiroMethod.match("丁半: 半 $20")).toBe(false);
      expect(chinchiroMethod.match("チンチロ")).toBe(false);
      // 軍資金の照会は wallet が受ける(#40)
      expect(chinchiroMethod.match("チンチロ: 軍資金")).toBe(false);
    });
  });


  it("player wins when their 目 beats the dealer's", async () => {
    mockDice(2, 2, 3, /* player */ 5, 5, 6, /* 復活・イベント抽選 */ 6);
    await chinchiroMethod.execute("チンチロ: $4", makeCtx(db, postMessage));
    expect(lastText()).toContain("親: :dice-2::dice-2::dice-3: 【3の目】");
    expect(lastText()).toContain("子: :dice-5::dice-5::dice-6: 【6の目】");
    expect(lastText()).toContain("子の勝ち :tada: 1倍付け +$4 / 軍資金 $14");
    expect(balance()).toBe(14);
    expect(history()[0]).toMatchObject({ outcome: "win", delta: 4, dealer_hand: "me", player_hand: "me" });
  });

  it("dealer re-rolls 目なし up to 3 times and loses on a full miss", async () => {
    mockDice(1, 3, 5, 2, 4, 6, 1, 4, 6, /* 復活・イベント抽選 */ 6);
    await chinchiroMethod.execute("チンチロ: $3", makeCtx(db, postMessage));
    expect(lastText()).toContain("(目なし) →");
    expect(lastText()).toContain("子: (親の目なしで決着)");
    expect(balance()).toBe(13);
    expect(JSON.parse(history()[0].dealer_rolls)).toHaveLength(3);
  });

  it("dealer ピンゾロ takes 5x immediately (capped at the balance) and triggers the relief loan", async () => {
    mockDice(1, 1, 1, /* 復活・イベント抽選 */ 6, 6);
    await chinchiroMethod.execute("チンチロ: $5", makeCtx(db, postMessage));
    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(lastText()).toContain("親の勝ち 5倍付け -$10 / 軍資金 $0");
    expect((postMessage.mock.calls[1][0] as { username: string }).username).toBe("帝愛ファイナンス株式会社");
    expect(balance()).toBe(1);
    expect(history().map((h) => h.outcome)).toEqual(["grant", "lose"]);
  });

  it("does not grant while a blackjack table still holds a stake (#21)", async () => {
    mockDice(1, 1, 1, /* 復活・イベント抽選 */ 6, 6);
    new BlackjackGameRepository(db).create({
      user_id: "U123",
      channel_id: "C123",
      total_bet: 5,
      table: { shoe: [], dealer: [], hands: [], activeHand: 0 },
    });
    await chinchiroMethod.execute("チンチロ: $5", makeCtx(db, postMessage));
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(balance()).toBe(0);
    expect(history().map((h) => h.outcome)).toEqual(["lose"]);
  });

  it("dealer ヒフミ pays 2x", async () => {
    mockDice(3, 2, 1, /* 復活・イベント抽選 */ 6);
    await chinchiroMethod.execute("チンチロ: $5", makeCtx(db, postMessage));
    expect(lastText()).toContain("子の勝ち :tada: 2倍付け +$10");
    expect(balance()).toBe(20);
  });

  it("player シゴロ wins 2x against a 目", async () => {
    mockDice(4, 4, 1, 4, 5, 6, /* 復活・イベント抽選 */ 6, 6);
    await chinchiroMethod.execute("チンチロ: $2", makeCtx(db, postMessage));
    expect(balance()).toBe(14);
  });

  it("player ヒフミ loses 2x", async () => {
    mockDice(4, 4, 1, 1, 2, 3, /* 復活・イベント抽選 */ 6, 6);
    await chinchiroMethod.execute("チンチロ: $2", makeCtx(db, postMessage));
    expect(lastText()).toContain("親の勝ち 2倍付け -$4 / 軍資金 $6");
    expect(balance()).toBe(6);
  });

  it("same 目 is a draw", async () => {
    mockDice(2, 2, 5, 6, 6, 5, /* 復活・イベント抽選 */ 6);
    await chinchiroMethod.execute("チンチロ: $2", makeCtx(db, postMessage));
    expect(lastText()).toContain("引き分け / 軍資金 $10");
    expect(balance()).toBe(10);
    expect(history()[0].outcome).toBe("draw");
  });

  it("rejects bets above balance without rolling", async () => {
    const result = await chinchiroMethod.execute("チンチロ: $11", makeCtx(db, postMessage));
    expect(result?.text).toBe("軍資金が不足しています(現在 $10)。");
    expect(postMessage).not.toHaveBeenCalled();
    expect(history()).toHaveLength(0);
  });

  it("rejects zero bets", async () => {
    const result = await chinchiroMethod.execute("チンチロ: $0", makeCtx(db, postMessage));
    expect(result?.text).toBe("賭け金は$1以上で入力してください。");
  });
});

describe("chinchiro omikuji table", () => {
  it("weights add up to 100", () => {
    expect(OMIKUJI.reduce((sum, o) => sum + o.weight, 0)).toBe(100);
    expect(new Set(OMIKUJI.map((o) => o.id)).size).toBe(OMIKUJI.length);
  });

  it("draws by weight", () => {
    expect(drawOmikuji(() => 0).id).toBe("tenun");
    expect(drawOmikuji(() => 0.029).id).toBe("tenun");
    expect(drawOmikuji(() => 0.03).id).toBe("kami");
    expect(drawOmikuji(() => 0.079).id).toBe("kami");
    expect(drawOmikuji(() => 0.08).id).toBe("kaketa");
    expect(drawOmikuji(() => 0.999).id).toBe("tanki");
  });

  it("超大吉 only comes from the first draw, not from redraws", () => {
    expect(drawOmikuji(() => 0, true).id).toBe("kami");
    expect(drawOmikuji(() => 0.999, true).id).toBe("tanki");
    for (let i = 0; i < 100; i++) expect(drawOmikuji(() => i / 100, true).id).not.toBe("tenun");
  });

  it("offering doubles its minimum and rate per redraw", () => {
    // 軍資金が少ないうちは最低額
    expect([1, 2, 3, 4].map((n) => offeringFor(n, 10, 10))).toEqual([1, 2, 4, 8]);
    // 割合は最初に引いたときの軍資金にかかり、賽銭で減った分は反映しない
    expect(offeringFor(1, 1000, 1000)).toBe(50);
    expect(offeringFor(2, 1000, 950)).toBe(100);
    expect(offeringFor(3, 1000, 850)).toBe(200);
    expect(offeringFor(4, 1000, 650)).toBe(300);
    expect(offeringFor(100, 10, 101)).toBe(31);
    expect(offeringFor(5, 10, 10)).toBe(8);
    // 引いた後に増やした軍資金には、今の軍資金で割合がかかる
    expect(offeringFor(1, 10, 1000)).toBe(50);
    // 端数は切り上げ
    expect(offeringFor(1, 30, 30)).toBe(2);
    expect(() => offeringFor(0, 10, 10)).toThrow(RangeError);
  });
});

describe("chinchiro jackpot rules", () => {
  const empty = { pool: 0, carry_cents: 0, last_user_id: null, last_amount: null, last_won_at: null };

  it("adds 5% of losses, carrying fractions in cents", () => {
    let s = contribute(empty, 1);
    expect(s).toMatchObject({ pool: 0, carry_cents: 5 });
    for (let i = 0; i < 19; i++) s = contribute(s, 1);
    expect(s).toMatchObject({ pool: 1, carry_cents: 0 });
    expect(contribute(empty, 1000)).toMatchObject({ pool: 50, carry_cents: 0 });
    expect(contribute(empty, 0)).toBe(empty);
  });

  it("adds offerings in full", () => {
    expect(addOffering({ ...empty, pool: 7 }, 8).pool).toBe(15);
  });

  it("pays at least $20 and at most 100x the bet", () => {
    expect(jackpotPayout(500, 10)).toEqual({ payout: 500, poolAfter: 0 });
    expect(jackpotPayout(5, 10)).toEqual({ payout: 20, poolAfter: 0 });
    expect(jackpotPayout(500, 1)).toEqual({ payout: 100, poolAfter: 400 });
  });
});

describe("chinchiro omikuji command", () => {
  let db: DrizzleDB;
  let sqlite: TestDb["sqlite"];
  let postMessage: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    ({ db, sqlite } = setupTestDb());
    postMessage = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    sqlite.close();
  });

  const today = () => jstDate(new Date());
  const row = () => new ChinchiroOmikujiRepository(db).get("U123", today());
  const balance = () => new UserBalanceRepository(db).get("U123");
  const setBalance = (n: number) => new UserBalanceRepository(db).set("U123", n);
  const run = (text: string) => chinchiroMethod.execute(text, makeCtx(db, postMessage));
  /** Math.random を固定する(くじは 0 で大吉、0.999 で最後のくじ)。 */
  const fixRandom = (r: number) => vi.spyOn(Math, "random").mockReturnValue(r);

  it("draws the first omikuji for free and keeps it for the day", async () => {
    fixRandom(0.04);
    const first = await run("チンチロ：おみくじ");
    expect(first?.username).toBe("賽の神社");
    expect(first?.text).toContain("【大吉】神の賽");
    expect(first?.text).toContain("引き直し: 賽銭 $1");
    expect(first?.text).toContain("回数無制限");
    expect(row()).toMatchObject({ omikuji: "kami", redraws: 0, first_balance: DEFAULT_BALANCE, offering_total: 0 });
    expect(balance()).toBe(DEFAULT_BALANCE);

    fixRandom(0.999);
    const again = await run("チンチロ：おみくじ");
    expect(again?.text).toContain("【大吉】神の賽");
    expect(row()?.omikuji).toBe("kami");
  });

  it("redraw without a draw is the free first draw", async () => {
    fixRandom(0.999);
    const res = await run("チンチロ：引き直し");
    expect(res?.text).toContain("【大凶】短気の賽");
    expect(row()?.redraws).toBe(0);
    expect(balance()).toBe(DEFAULT_BALANCE);
  });

  it("charges the final tier repeatedly while funds allow", async () => {
    fixRandom(0.999);
    await run("チンチロ：おみくじ");
    fixRandom(0);
    const res = await run("チンチロ：引き直し");
    expect(res?.text).toContain("賽銭 $1 を納めました(軍資金 $9)");
    expect(res?.text).toContain("【大吉】神の賽");
    expect(res?.text).toContain("引き直し: 賽銭 $2");
    await run("チンチロ：引き直し"); // $2
    await run("チンチロ：引き直し"); // $4
    expect(balance()).toBe(DEFAULT_BALANCE - 7);
    // 4 回目の $8 は、払うと軍資金が残らない
    const blocked = await run("チンチロ：引き直し");
    expect(blocked?.text).toContain("引き直せません");
    expect(balance()).toBe(3);

    setBalance(100);
    await run("チンチロ：引き直し");
    expect(balance()).toBe(70);
    expect(row()).toMatchObject({ redraws: 4, offering_total: 37 });
    const fifth = await run("チンチロ：引き直し");
    expect(fifth?.text).toContain("賽銭 $21 を納めました");
    expect(balance()).toBe(49);
    expect(row()).toMatchObject({ redraws: 5, offering_total: 58 });
    expect(new ChinchiroJackpotRepository(db).get().pool).toBe(58);
  });

  it("同じ粘りの賽を引き直しても覚醒し直し、裏覚醒を再抽選する", async () => {
    fixRandom(.35);
    await run("チンチロ：おみくじ");
    const rolls = [2, 2, 3, 1, 3, 5, 2, 4, 6, 1, 4, 6, 5, 5, 6];
    mockDice(...rolls, 6, 6, 6);
    await run("チンチロ: $1");
    expect(postMessage.mock.calls[0][0].text).toContain("覚醒！ 不屈");
    fixRandom(.35);
    await run("チンチロ：引き直し");
    expect(row()?.omikuji).toBe("nebari");
    mockDice(...rolls, 1, 1, 6, 6);
    await run("チンチロ: $1");
    expect(postMessage.mock.calls[1][0].text).toContain("裏覚醒・強欲！ 不屈");
    expect(postMessage.mock.calls[1][0].text).not.toContain("覚醒初勝利");
  });

  it("cannot redraw down to $0 (no endless redraws via the relief loan)", async () => {
    setBalance(1);
    await run("チンチロ：おみくじ");
    const res = await run("チンチロ：引き直し");
    expect(res?.text).toContain("引き直せません");
    expect(balance()).toBe(1);
    expect(row()?.redraws).toBe(0);
  });

  it("shows today's dice on bets and records it in the history", async () => {
    new ChinchiroOmikujiRepository(db).save({
      user_id: "U123",
      date: today(),
      omikuji: "tanki",
      redraws: 0,
      first_balance: 10,
      offering_total: 0,
    });
    // 親は 3の目。子は短気の賽で 2 回しか振れず、目なしのまま負け。
    mockDice(2, 2, 3, /* player */ 1, 3, 5, 2, 4, 6, /* 復活・イベント抽選 */ 6, 6);
    await run("チンチロ: $2");
    const text = (postMessage.mock.calls[0][0] as { text: string }).text;
    expect(text).toContain("今日の賽: 【大凶】短気の賽");
    expect(text).toContain("親の勝ち 1倍付け -$2");
    const h = new ChinchiroHistoryRepository(db).listByUser("U123")[0];
    expect(JSON.parse(h.player_rolls)).toHaveLength(2);
    expect(h.omikuji).toBe("tanki");
  });

  it("粘りの賽 lets the player throw a 4th time", async () => {
    new ChinchiroOmikujiRepository(db).save({
      user_id: "U123",
      date: today(),
      omikuji: "nebari",
      redraws: 0,
      first_balance: 10,
      offering_total: 0,
    });
    mockDice(2, 2, 3, /* player */ 1, 3, 5, 2, 4, 6, 1, 4, 6, 5, 5, 6, /* 裏覚醒・神域・大開運祭 */ 6, 6, 6);
    await run("チンチロ: $2");
    const h = new ChinchiroHistoryRepository(db).listByUser("U123")[0];
    expect(JSON.parse(h.player_rolls)).toHaveLength(4);
    expect(h.outcome).toBe("win");
  });

  it("超大吉 doubles wins for the next 30 games, counting every game", async () => {
    fixRandom(0);
    const drawn = await run("チンチロ：おみくじ");
    expect(drawn?.text).toContain("【超大吉】天運の賽");
    expect(drawn?.text).toContain(`天運 あと${BLESSING_GAMES}回`);
    expect(row()?.blessing_left).toBe(BLESSING_GAMES);
    vi.restoreAllMocks();

    mockDice(2, 2, 3, /* player */ 5, 5, 6, /* 復活・イベント抽選 */ 6);
    await run("チンチロ: $4");
    const text = (postMessage.mock.calls[0][0] as { text: string }).text;
    expect(text).toContain(`今日の賽: 【超大吉】天運の賽 天運 あと${BLESSING_GAMES - 1}回`);
    expect(text).toContain("子の勝ち :tada: 1倍付け 天運で2倍 +$8 / 軍資金 $18");
    vi.restoreAllMocks();

    // 負けは 2 倍にならないが、回数は減る
    mockDice(2, 2, 5, /* player */ 1, 1, 3, /* 復活・イベント抽選 */ 6, 6);
    await run("チンチロ: $2");
    expect(balance()).toBe(16);
    expect(row()?.blessing_left).toBe(BLESSING_GAMES - 2);
  });

  it("the blessing runs out", async () => {
    new ChinchiroOmikujiRepository(db).save({
      user_id: "U123",
      date: today(),
      omikuji: "tenun",
      redraws: 0,
      first_balance: 10,
      offering_total: 0,
      blessing_left: 1,
    });
    mockDice(2, 2, 3, 5, 5, 6, /* 神域 */ 6, /* next game */ 2, 2, 3, 5, 5, 6, /* 復活・イベント抽選 */ 6);
    await run("チンチロ: $1");
    await run("チンチロ: $1");
    expect(balance()).toBe(DEFAULT_BALANCE + 2 + 1);
    expect(row()?.blessing_left).toBe(0);
    const text = (postMessage.mock.calls[1][0] as { text: string }).text;
    expect(text).not.toContain("天運 あと");
    expect(text).not.toContain("天運で2倍");
    expect(text).toContain("子の勝ち :tada: 1倍付け +$1");
  });

  it("redrawing 超大吉 gives up the blessing", async () => {
    fixRandom(0);
    await run("チンチロ：おみくじ");
    await run("チンチロ：引き直し");
    expect(row()).toMatchObject({ omikuji: "kami", blessing_left: 0 });
  });

  it("bets without an omikuji use fair dice and record null", async () => {
    mockDice(2, 2, 3, 5, 5, 6, /* 復活・イベント抽選 */ 6);
    await run("チンチロ: $2");
    const text = (postMessage.mock.calls[0][0] as { text: string }).text;
    expect(text).not.toContain("今日の賽");
    expect(new ChinchiroHistoryRepository(db).listByUser("U123")[0].omikuji).toBeNull();
  });
});

describe("chinchiro jackpot", () => {
  let db: DrizzleDB;
  let sqlite: TestDb["sqlite"];
  let postMessage: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    ({ db, sqlite } = setupTestDb());
    postMessage = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    sqlite.close();
  });

  const pot = () => new ChinchiroJackpotRepository(db).get();
  const setPool = (pool: number) =>
    new ChinchiroJackpotRepository(db).save({ pool, carry_cents: 0, last_user_id: null, last_amount: null, last_won_at: null });
  const balance = () => new UserBalanceRepository(db).get("U123");
  const run = (text: string) => chinchiroMethod.execute(text, makeCtx(db, postMessage));
  const text = (i = 0) => (postMessage.mock.calls[i][0] as { text: string }).text;

  it("player ピンゾロ + 神の賽 1 opens the offering box", async () => {
    setPool(300);
    mockDice(2, 2, 3, /* player */ 1, 1, 1, /* 神の賽 */ 1, /* 復活・イベント抽選 */ 6, 6);
    await run("チンチロ: $5");
    expect(text()).toContain("神の賽: :dice-1: 賽銭箱が開いた！ +$300");
    expect(text()).toContain("子の勝ち :tada: 5倍付け +$25 / 軍資金 $335");
    expect(postMessage).toHaveBeenCalledTimes(2);
    expect((postMessage.mock.calls[1][0] as { username: string }).username).toBe("賽の神社");
    expect(text(1)).toContain("$300 を受け取りました(賽銭箱の残り $0)");
    expect(balance()).toBe(335);
    expect(pot()).toMatchObject({ pool: 0, last_user_id: "U123", last_amount: 300 });
    const h = new ChinchiroHistoryRepository(db).listByUser("U123")[0];
    expect(h).toMatchObject({ outcome: "win", delta: 325, jackpot: 300, balance_after: 335 });
  });

  it("a small bet takes at most 100x and leaves the rest", async () => {
    setPool(500);
    mockDice(2, 2, 3, 1, 1, 1, 1, /* 復活・イベント抽選 */ 6, 6);
    await run("チンチロ: $1");
    expect(balance()).toBe(DEFAULT_BALANCE + 5 + 100);
    expect(pot().pool).toBe(400);
  });

  it("an empty box still pays the $20 minimum", async () => {
    mockDice(2, 2, 3, 1, 1, 1, 1, /* 復活・イベント抽選 */ 6, 6);
    await run("チンチロ: $1");
    expect(balance()).toBe(DEFAULT_BALANCE + 5 + 20);
    expect(pot().pool).toBe(0);
  });

  it("神の賽 other than 1 does not open it", async () => {
    setPool(300);
    mockDice(2, 2, 3, 1, 1, 1, 4, /* 復活・イベント抽選 */ 6, 6);
    await run("チンチロ: $5");
    expect(text()).toContain("神の賽: :dice-4: 賽銭箱は開かなかった");
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(balance()).toBe(DEFAULT_BALANCE + 25);
    expect(pot().pool).toBe(300);
    expect(new ChinchiroHistoryRepository(db).listByUser("U123")[0].jackpot).toBeNull();
  });

  it("only the player's ピンゾロ rolls 神の賽", async () => {
    // 親のピンゾロ: 神の賽は振らない(振ったら dice exhausted で落ちる)
    mockDice(1, 1, 1, /* 復活・イベント抽選 */ 6, 6);
    await run("チンチロ: $1");
    expect(text()).not.toContain("神の賽");
  });

  it("losses and redraw offerings go into the box", async () => {
    new UserBalanceRepository(db).set("U123", 1000);
    mockDice(2, 2, 5, /* player */ 1, 1, 3, /* 復活・イベント抽選 */ 6, 6);
    await run("チンチロ: $100");
    expect(pot()).toMatchObject({ pool: 5, carry_cents: 0 });
    vi.restoreAllMocks();

    vi.spyOn(Math, "random").mockReturnValue(0.5);
    await run("チンチロ：おみくじ");
    await run("チンチロ：引き直し"); // 5% × $900 = $45
    expect(pot().pool).toBe(50);
  });

  it("shows the box and the last winner", async () => {
    expect(chinchiroMethod.match("チンチロ：賽銭箱")).toBe(true);
    setPool(42);
    const res = await run("チンチロ：賽銭箱");
    expect(res?.username).toBe("賽の神社");
    expect(res?.text).toContain("賽銭箱: $42");
    expect(res?.text).not.toContain("前回");

    mockDice(2, 2, 3, 1, 1, 1, 1, /* 復活・イベント抽選 */ 6, 6);
    await run("チンチロ: $1");
    const after = await run("チンチロ：賽銭箱");
    expect(after?.text).toContain("前回: <@U123> が $42");
  });
});
