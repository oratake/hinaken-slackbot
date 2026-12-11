import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@slackbot/db";
import {
  UserBalanceRepository,
  ChinchiroHistoryRepository,
  ChinchiroOmikujiRepository,
  DEFAULT_BALANCE,
  jstDate,
} from "@slackbot/db";
import type { DrizzleDB } from "@slackbot/db";
import type { MethodContext } from "./base.js";
import { chinchiroMethod, evaluateHand } from "./chinchiro.js";
import { MAX_REDRAWS, OMIKUJI, drawOmikuji, offeringFor } from "./chinchiroOmikuji.js";

function setupDb() {
  const sqlite = new Database(":memory:");
  const db = drizzle(sqlite, { schema });
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS user_balances (
      user_id TEXT PRIMARY KEY,
      balance INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chinchiro_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      bet INTEGER NOT NULL,
      dealer_rolls TEXT NOT NULL,
      dealer_hand TEXT NOT NULL,
      player_rolls TEXT NOT NULL,
      player_hand TEXT NOT NULL,
      outcome TEXT NOT NULL,
      delta INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      omikuji TEXT
    );
    CREATE TABLE IF NOT EXISTS chinchiro_omikuji (
      user_id TEXT NOT NULL,
      date TEXT NOT NULL,
      omikuji TEXT NOT NULL,
      redraws INTEGER NOT NULL,
      first_balance INTEGER NOT NULL,
      offering_total INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, date)
    );
  `);
  return { db, sqlite };
}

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
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let sqlite: Database.Database;
  let postMessage: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    ({ db, sqlite } = setupDb());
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
    it("matches bet and balance commands", () => {
      expect(chinchiroMethod.match("チンチロ: $10")).toBe(true);
      expect(chinchiroMethod.match("チンチロ：$ 5")).toBe(true);
      expect(chinchiroMethod.match("チンチロリン: $5")).toBe(true);
      expect(chinchiroMethod.match("チンチロ: 軍資金")).toBe(true);
      expect(chinchiroMethod.match("チンチロ：おみくじ")).toBe(true);
      expect(chinchiroMethod.match("チンチロリン: 引き直し")).toBe(true);
    });

    it("does not match other inputs", () => {
      expect(chinchiroMethod.match("チンチロ: 10")).toBe(false);
      expect(chinchiroMethod.match("丁半: 半 $20")).toBe(false);
      expect(chinchiroMethod.match("チンチロ")).toBe(false);
    });
  });

  it("reports the shared balance", async () => {
    const result = await chinchiroMethod.execute("チンチロ: 軍資金", makeCtx(db, postMessage));
    expect(result?.text).toBe(`軍資金: $${DEFAULT_BALANCE}`);
    expect(result?.username).toBe("地下チンチロ会場");
  });

  it("player wins when their 目 beats the dealer's", async () => {
    mockDice(2, 2, 3, /* player */ 5, 5, 6);
    await chinchiroMethod.execute("チンチロ: $4", makeCtx(db, postMessage));
    expect(lastText()).toContain("親: :dice-2::dice-2::dice-3: 【3の目】");
    expect(lastText()).toContain("子: :dice-5::dice-5::dice-6: 【6の目】");
    expect(lastText()).toContain("子の勝ち :tada: 1倍付け +$4 / 軍資金 $14");
    expect(balance()).toBe(14);
    expect(history()[0]).toMatchObject({ outcome: "win", delta: 4, dealer_hand: "me", player_hand: "me" });
  });

  it("dealer re-rolls 目なし up to 3 times and loses on a full miss", async () => {
    mockDice(1, 3, 5, 2, 4, 6, 1, 4, 6);
    await chinchiroMethod.execute("チンチロ: $3", makeCtx(db, postMessage));
    expect(lastText()).toContain("(目なし) →");
    expect(lastText()).toContain("子: (親の目なしで決着)");
    expect(balance()).toBe(13);
    expect(JSON.parse(history()[0].dealer_rolls)).toHaveLength(3);
  });

  it("dealer ピンゾロ takes 5x immediately (capped at the balance) and triggers the relief loan", async () => {
    mockDice(1, 1, 1);
    await chinchiroMethod.execute("チンチロ: $5", makeCtx(db, postMessage));
    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(lastText()).toContain("親の勝ち 5倍付け -$10 / 軍資金 $0");
    expect((postMessage.mock.calls[1][0] as { username: string }).username).toBe("帝愛ファイナンス株式会社");
    expect(balance()).toBe(1);
    expect(history().map((h) => h.outcome)).toEqual(["grant", "lose"]);
  });

  it("dealer ヒフミ pays 2x", async () => {
    mockDice(3, 2, 1);
    await chinchiroMethod.execute("チンチロ: $5", makeCtx(db, postMessage));
    expect(lastText()).toContain("子の勝ち :tada: 2倍付け +$10");
    expect(balance()).toBe(20);
  });

  it("player シゴロ wins 2x against a 目", async () => {
    mockDice(4, 4, 1, 4, 5, 6);
    await chinchiroMethod.execute("チンチロ: $2", makeCtx(db, postMessage));
    expect(balance()).toBe(14);
  });

  it("player ヒフミ loses 2x", async () => {
    mockDice(4, 4, 1, 1, 2, 3);
    await chinchiroMethod.execute("チンチロ: $2", makeCtx(db, postMessage));
    expect(lastText()).toContain("親の勝ち 2倍付け -$4 / 軍資金 $6");
    expect(balance()).toBe(6);
  });

  it("same 目 is a draw", async () => {
    mockDice(2, 2, 5, 6, 6, 5);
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
    expect(drawOmikuji(() => 0).id).toBe("kami");
    expect(drawOmikuji(() => 0.049).id).toBe("kami");
    expect(drawOmikuji(() => 0.05).id).toBe("kaketa");
    expect(drawOmikuji(() => 0.999).id).toBe("tanki");
  });

  it("offering doubles its minimum and rate per redraw", () => {
    // 軍資金が少ないうちは最低額
    expect([1, 2, 3, 4].map((n) => offeringFor(n, 10, 10))).toEqual([1, 2, 4, 8]);
    // 割合は最初に引いたときの軍資金にかかり、賽銭で減った分は反映しない
    expect(offeringFor(1, 1000, 1000)).toBe(50);
    expect(offeringFor(2, 1000, 950)).toBe(100);
    expect(offeringFor(3, 1000, 850)).toBe(200);
    expect(offeringFor(4, 1000, 650)).toBe(400);
    // 引いた後に増やした軍資金には、今の軍資金で割合がかかる
    expect(offeringFor(1, 10, 1000)).toBe(50);
    // 端数は切り上げ
    expect(offeringFor(1, 30, 30)).toBe(2);
    expect(() => offeringFor(MAX_REDRAWS + 1, 10, 10)).toThrow(RangeError);
  });
});

describe("chinchiro omikuji command", () => {
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let sqlite: Database.Database;
  let postMessage: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    ({ db, sqlite } = setupDb());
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
    fixRandom(0);
    const first = await run("チンチロ：おみくじ");
    expect(first?.username).toBe("賽の神社");
    expect(first?.text).toContain("【大吉】神の賽");
    expect(first?.text).toContain("引き直し: 賽銭 $1(あと4回)");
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

  it("redraws for an increasing offering, up to the daily limit", async () => {
    fixRandom(0.999);
    await run("チンチロ：おみくじ");
    fixRandom(0);
    const res = await run("チンチロ：引き直し");
    expect(res?.text).toContain("賽銭 $1 を納めました(軍資金 $9)");
    expect(res?.text).toContain("【大吉】神の賽");
    expect(res?.text).toContain("引き直し: 賽銭 $2(あと3回)");
    await run("チンチロ：引き直し"); // $2
    await run("チンチロ：引き直し"); // $4
    expect(balance()).toBe(DEFAULT_BALANCE - 7);
    // 4 回目の $8 は、払うと軍資金が残らない
    const blocked = await run("チンチロ：引き直し");
    expect(blocked?.text).toContain("引き直せません");
    expect(balance()).toBe(3);

    setBalance(100);
    await run("チンチロ：引き直し"); // max($8, 40% × $100) = $40
    expect(balance()).toBe(60);
    expect(row()).toMatchObject({ redraws: 4, offering_total: 47 });
    const done = await run("チンチロ：引き直し");
    expect(done?.text).toContain("本日の引き直しは終わりです");
    expect(balance()).toBe(60);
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
    mockDice(2, 2, 3, /* player */ 1, 3, 5, 2, 4, 6);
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
    mockDice(2, 2, 3, /* player */ 1, 3, 5, 2, 4, 6, 1, 4, 6, 5, 5, 6);
    await run("チンチロ: $2");
    const h = new ChinchiroHistoryRepository(db).listByUser("U123")[0];
    expect(JSON.parse(h.player_rolls)).toHaveLength(4);
    expect(h.outcome).toBe("win");
  });

  it("bets without an omikuji use fair dice and record null", async () => {
    mockDice(2, 2, 3, 5, 5, 6);
    await run("チンチロ: $2");
    const text = (postMessage.mock.calls[0][0] as { text: string }).text;
    expect(text).not.toContain("今日の賽");
    expect(new ChinchiroHistoryRepository(db).listByUser("U123")[0].omikuji).toBeNull();
  });
});
