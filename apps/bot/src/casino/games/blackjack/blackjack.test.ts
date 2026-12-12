import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { UserBalanceRepository, BlackjackGameRepository, DEFAULT_BALANCE } from "@slackbot/db";
import type { DrizzleDB } from "@slackbot/db";
import type { WebClient } from "@slack/web-api";
import type { MethodContext } from "../../../method.js";
import { setupTestDb, type TestDb } from "../../../testing/db.js";
import type { Card, Rank } from "./engine.js";

const shoeQueue: Card[][] = [];

vi.mock("./engine.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./engine.js")>();
  return {
    ...actual,
    createShoe: () => {
      const shoe = shoeQueue.shift();
      if (!shoe) throw new Error("shoe not prepared");
      return shoe;
    },
  };
});

const { blackjackMethod, handleBlackjackAction } = await import("./index.js");

/** 配る順(プレイヤー, ディーラー, プレイヤー, ディーラー, 以降の引き)に並べた山札。残りは 2 で埋める。 */
function prepareShoe(...ranks: Rank[]) {
  const cards: Card[] = ranks.map((rank) => ({ rank, suit: "S" }));
  while (cards.length < 30) cards.push({ rank: "2", suit: "H" });
  shoeQueue.push(cards);
}

interface Button {
  action_id: string;
  value: string;
}

function makeClient() {
  return {
    chat: {
      postMessage: vi.fn().mockResolvedValue({ ok: true, ts: "1700000000.000100" }),
      update: vi.fn().mockResolvedValue({ ok: true }),
      postEphemeral: vi.fn().mockResolvedValue({ ok: true }),
      getPermalink: vi.fn().mockResolvedValue({ ok: true, permalink: "https://example.slack.com/archives/C1/p1" }),
    },
  };
}

type FakeClient = ReturnType<typeof makeClient>;

function makeCtx(db: DrizzleDB, client: FakeClient, text = ""): MethodContext {
  return {
    event: { type: "message", text, user: "U1", channel: "C1" },
    client: client as unknown as WebClient,
    db,
  } as MethodContext;
}

/** 直近の投稿/更新に含まれるボタン。 */
function buttonsOf(call: unknown[] | undefined): Button[] {
  const arg = call?.[0] as { blocks?: { type: string; elements?: Button[] }[] } | undefined;
  return arg?.blocks?.find((b) => b.type === "actions")?.elements ?? [];
}

function lastText(fn: ReturnType<typeof vi.fn>): string {
  const call = fn.mock.calls.at(-1)?.[0] as { text: string } | undefined;
  return call?.text ?? "";
}

describe("blackjackMethod", () => {
  let db: DrizzleDB;
  let sqlite: TestDb["sqlite"];
  let client: FakeClient;
  let balances: UserBalanceRepository;
  let games: BlackjackGameRepository;

  async function start(text: string) {
    return blackjackMethod.execute(text, makeCtx(db, client, text));
  }

  async function press(actionId: string, userId = "U1", value?: string) {
    const v = value ?? buttonsOf(client.chat.update.mock.calls.at(-1) ?? client.chat.postMessage.mock.calls[0])[0].value;
    await handleBlackjackAction(
      { actionId: `blackjack:${actionId}`, value: v, userId, channelId: "C1" },
      client as unknown as WebClient,
      db
    );
  }

  beforeEach(() => {
    ({ db, sqlite } = setupTestDb());
    client = makeClient();
    balances = new UserBalanceRepository(db);
    games = new BlackjackGameRepository(db);
    shoeQueue.length = 0;
  });

  afterEach(() => {
    sqlite.close();
  });

  describe("match", () => {
    it.each(["ブラックジャック: $10", "BJ: $10", "bj：$ 10", "ブラックジャック: 軍資金"])("%s にマッチする", (t) => {
      expect(blackjackMethod.match(t)).toBe(true);
    });
    it.each(["ブラックジャック: 10", "BJ $10", "チンチロ: $10"])("%s にはマッチしない", (t) => {
      expect(blackjackMethod.match(t)).toBe(false);
    });
  });

  it("軍資金を照会できる", async () => {
    const res = await start("ブラックジャック: 軍資金");
    expect(res).toMatchObject({ text: `軍資金: $${DEFAULT_BALANCE}`, username: "地下カジノ" });
  });

  it("開始すると賭け金を保留し、ボタン付きの卓を投稿して ts を保存する", async () => {
    prepareShoe("9", "7", "5", "10"); // プレイヤー 14 / ディーラー 7 + 伏せ札
    await start("BJ: $4");

    expect(balances.get("U1")).toBe(DEFAULT_BALANCE - 4);
    expect(client.chat.postMessage).toHaveBeenCalledTimes(1);
    expect(buttonsOf(client.chat.postMessage.mock.calls[0]).map((b) => b.action_id)).toEqual([
      "blackjack:hit",
      "blackjack:stand",
      "blackjack:double",
    ]);
    const row = games.findPlaying("U1");
    expect(row?.message_ts).toBe("1700000000.000100");
    expect(row?.total_bet).toBe(4);
  });

  it("残高不足なら開始しない", async () => {
    const res = await start("BJ: $11");
    expect(res?.text).toContain("軍資金が不足しています(現在 $10)");
    expect(games.findPlaying("U1")).toBeUndefined();
    expect(balances.get("U1")).toBe(DEFAULT_BALANCE);
  });

  it("進行中の卓があれば新しい卓を開かずリンクを返す", async () => {
    prepareShoe("9", "7", "5", "10");
    await start("BJ: $1");
    const res = await start("BJ: $1");
    expect(res?.text).toContain("進行中の卓があります");
    expect(res?.text).toContain("https://example.slack.com/archives/C1/p1");
    expect(balances.get("U1")).toBe(DEFAULT_BALANCE - 1);
  });

  it("ナチュラル BJ は配った時点で 1.5 倍(切り捨て)で精算する", async () => {
    prepareShoe("A", "9", "K", "8");
    await start("BJ: $3");
    // 10 - 3 + (3 + floor(4.5)) = 14
    expect(balances.get("U1")).toBe(14);
    expect(buttonsOf(client.chat.postMessage.mock.calls[0])).toEqual([]);
    expect(games.findPlaying("U1")).toBeUndefined();
    expect(lastText(client.chat.postMessage)).toContain("収支 +$4");
  });

  it("ヒットでバーストすると決着し、ボタンが消える", async () => {
    prepareShoe("10", "7", "6", "10", "K"); // 16 → K でバースト
    await start("BJ: $2");
    await press("hit");

    expect(client.chat.update).toHaveBeenCalledTimes(1);
    expect(buttonsOf(client.chat.update.mock.calls[0])).toEqual([]);
    expect(lastText(client.chat.update)).toContain("バースト");
    expect(balances.get("U1")).toBe(8);
    expect(games.findPlaying("U1")).toBeUndefined();
  });

  it("スタンドで勝つと 2 倍返しになる", async () => {
    prepareShoe("10", "10", "9", "7"); // 19 vs 17
    await start("BJ: $5");
    await press("stand");
    expect(balances.get("U1")).toBe(15);
  });

  it("持ち主以外が押すと ephemeral で断り、卓は変わらない", async () => {
    prepareShoe("10", "7", "6", "10");
    await start("BJ: $2");
    await press("hit", "U2");

    expect(client.chat.postEphemeral).toHaveBeenCalledWith(
      expect.objectContaining({ channel: "C1", user: "U2", text: expect.stringContaining("あなたの卓ではありません") })
    );
    expect(client.chat.update).not.toHaveBeenCalled();
    expect(games.findPlaying("U1")?.seq).toBe(0);
  });

  it("古いボタン(二重押し)は卓を進めず、いまの状態で描き直す", async () => {
    prepareShoe("2", "7", "3", "10", "2", "2"); // 5 → ヒット 7 → ヒット 9
    await start("BJ: $1");
    const firstValue = buttonsOf(client.chat.postMessage.mock.calls[0])[0].value;
    await press("hit", "U1", firstValue);
    await press("hit", "U1", firstValue);

    expect(games.findPlaying("U1")?.seq).toBe(1);
    // 2 回目は前回の chat.update を取りこぼした場合の回復として、同じ盤面(seq 1 のボタン)を描き直す。
    expect(client.chat.update).toHaveBeenCalledTimes(2);
    expect(client.chat.update.mock.calls[1][0]).toEqual(client.chat.update.mock.calls[0][0]);
    expect(buttonsOf(client.chat.update.mock.calls[1])[0].value).not.toBe(firstValue);
  });

  it("決着時の描き直しに失敗しても、残ったボタンを押せば結果で描き直す(精算はやり直さない) (#23)", async () => {
    prepareShoe("10", "10", "9", "7"); // 19 vs 17
    await start("BJ: $5");
    const value = buttonsOf(client.chat.postMessage.mock.calls[0])[0].value;
    client.chat.update.mockRejectedValueOnce(new Error("slack down"));
    await expect(press("stand", "U1", value)).rejects.toThrow("slack down");
    expect(balances.get("U1")).toBe(15);

    await press("hit", "U1", value);

    expect(client.chat.update).toHaveBeenCalledTimes(2);
    expect(client.chat.update.mock.calls[1][0]).toEqual(client.chat.update.mock.calls[0][0]);
    expect(buttonsOf(client.chat.update.mock.calls[1])).toEqual([]);
    expect(balances.get("U1")).toBe(15);
    expect(client.chat.postMessage).toHaveBeenCalledTimes(1);
  });

  it("持ち主以外が決着済みの卓のボタンを押しても描き直さない", async () => {
    prepareShoe("10", "10", "9", "7");
    await start("BJ: $5");
    const value = buttonsOf(client.chat.postMessage.mock.calls[0])[0].value;
    await press("stand", "U1", value);
    await press("hit", "U2", value);

    expect(client.chat.update).toHaveBeenCalledTimes(1);
    expect(client.chat.postEphemeral).toHaveBeenCalledTimes(1);
  });

  it("卓の ts を保存できていなければ、押されたメッセージを描き直す", async () => {
    client.chat.postMessage.mockResolvedValueOnce({ ok: true });
    prepareShoe("2", "7", "3", "10", "2", "2");
    await start("BJ: $1");
    expect(games.findPlaying("U1")?.message_ts).toBe("");

    const value = buttonsOf(client.chat.postMessage.mock.calls[0])[0].value;
    await handleBlackjackAction(
      { actionId: "blackjack:hit", value, userId: "U1", channelId: "C1", messageTs: "1700000000.000200" },
      client as unknown as WebClient,
      db
    );

    expect(client.chat.update).toHaveBeenCalledWith(expect.objectContaining({ channel: "C1", ts: "1700000000.000200" }));
  });

  it("残高が足りないとダブル・スプリットのボタンを出さず、押されても無視する", async () => {
    prepareShoe("8", "7", "8", "10");
    await start("BJ: $10"); // 残高 0
    expect(buttonsOf(client.chat.postMessage.mock.calls[0]).map((b) => b.action_id)).toEqual([
      "blackjack:hit",
      "blackjack:stand",
    ]);
    await press("double");
    await press("split");
    expect(client.chat.update).not.toHaveBeenCalled();
    expect(balances.get("U1")).toBe(0);
  });

  it("ダブルは同額を追加で保留し、1 枚引いて精算する", async () => {
    prepareShoe("6", "10", "5", "7", "10"); // 11 → ダブルで 21 / ディーラー 17
    await start("BJ: $3");
    await press("double");
    // 10 - 3 - 3 + 12 = 16
    expect(balances.get("U1")).toBe(16);
    expect(lastText(client.chat.update)).toContain("ダブル");
  });

  it("スプリットは同額を追加で保留し、ハンドごとに精算する", async () => {
    // 8,8 vs 10+7。スプリット後: ハンド1 8+10=18、ハンド2 8+9=17
    prepareShoe("8", "10", "8", "7", "10", "9");
    await start("BJ: $2");
    await press("split");
    expect(balances.get("U1")).toBe(6);
    expect(games.findPlaying("U1")?.total_bet).toBe(4);

    await press("stand");
    await press("stand");
    // ハンド1 勝ち(+4 返し) / ハンド2 引き分け(+2 返し) → 6 + 6 = 12
    expect(balances.get("U1")).toBe(12);
    expect(lastText(client.chat.update)).toMatch(/ハンド1.*勝ち/);
    expect(lastText(client.chat.update)).toMatch(/ハンド2.*引き分け/);
  });

  it("決着後に $0 なら帝愛ファイナンスから $1 を貸し付ける", async () => {
    prepareShoe("10", "10", "6", "10", "K");
    await start("BJ: $10");
    await press("hit");

    expect(balances.get("U1")).toBe(1);
    expect(client.chat.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ username: "帝愛ファイナンス株式会社", text: expect.stringContaining("金:$1") })
    );
    const row = games.get(1);
    expect(row).toMatchObject({ status: "finished", granted: true, balance_after: 0, delta: -10, shoe: "[]" });
  });

  it("卓の投稿に失敗したら卓を取り消して保留金を返す", async () => {
    prepareShoe("9", "7", "5", "10");
    client.chat.postMessage.mockRejectedValueOnce(new Error("slack down"));
    await expect(start("BJ: $4")).rejects.toThrow("slack down");
    expect(balances.get("U1")).toBe(DEFAULT_BALANCE);
    expect(games.findPlaying("U1")).toBeUndefined();
  });
});
