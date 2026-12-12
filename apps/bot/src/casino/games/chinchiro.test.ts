import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@slackbot/db";
import { UserBalanceRepository, ChinchiroHistoryRepository, DEFAULT_BALANCE } from "@slackbot/db";
import type { DrizzleDB } from "@slackbot/db";
import type { MethodContext } from "../../method.js";
import { chinchiroMethod, evaluateHand } from "./chinchiro.js";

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
      created_at TEXT NOT NULL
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
