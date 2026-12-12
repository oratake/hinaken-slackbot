import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@slackbot/db";
import { UserBalanceRepository, BetHistoryRepository, DEFAULT_BALANCE } from "@slackbot/db";
import type { DrizzleDB } from "@slackbot/db";
import type { MethodContext } from "../../method.js";
import { chohanMethod } from "./chohan.js";

function setupDb() {
  const sqlite = new Database(":memory:");
  const db = drizzle(sqlite, { schema });
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS user_balances (
      user_id TEXT PRIMARY KEY,
      balance INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS bet_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      bet INTEGER NOT NULL,
      pick TEXT NOT NULL,
      die1 INTEGER NOT NULL,
      die2 INTEGER NOT NULL,
      sum INTEGER NOT NULL,
      outcome TEXT NOT NULL,
      balance_after INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  return { db, sqlite };
}

/** Math.random を制御してダイス目を決定的にする(die = floor(r*6)+1)。 */
function mockDice(...values: number[]) {
  // 各ダイス目の下限.random: 1→0, 2→1/6, ...
  const spy = vi.spyOn(Math, "random");
  let call = 0;
  spy.mockImplementation(() => {
    const die = values[call++];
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

describe("chohanMethod", () => {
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

  describe("match", () => {
    it("matches bet and balance commands", () => {
      expect(chohanMethod.match("丁半: 半 $20")).toBe(true);
      expect(chohanMethod.match("丁半：丁 $10")).toBe(true);
      expect(chohanMethod.match("丁半:軍資金")).toBe(true);
      expect(chohanMethod.match(" 丁半: 半 $20 ")).toBe(true);
    });

    it("does not match other inputs", () => {
      expect(chohanMethod.match("3d6")).toBe(false);
      expect(chohanMethod.match("丁半: 裏 $20")).toBe(false);
      expect(chohanMethod.match("丁半: 半 20")).toBe(false);
      expect(chohanMethod.match("デデデ3")).toBe(false);
    });
  });

  describe("balance query", () => {
    it("reports default balance for unknown users", async () => {
      const ctx = makeCtx(db, postMessage);
      const result = await chohanMethod.execute("丁半: 軍資金", ctx);
      expect(result?.text).toBe(`軍資金: $${DEFAULT_BALANCE}`);
      expect(result?.username).toBe("公益財団法人 丁半競技連盟");
      expect(result?.iconEmoji).toBe(":atarime:");
    });

    it("formats balance with thousands separators", async () => {
      new UserBalanceRepository(db).set("U123", 1100);
      const ctx = makeCtx(db, postMessage);
      const result = await chohanMethod.execute("丁半: 軍資金", ctx);
      expect(result?.text).toBe("軍資金: $1,100");
    });
  });

  describe("betting", () => {
    it("wins when sum parity matches pick (even=cho)", async () => {
      // 1 + 4 = 5 (odd) → pick 半 wins
      mockDice(1, 4);
      new UserBalanceRepository(db).set("U123", 10);
      const ctx = makeCtx(db, postMessage);
      await chohanMethod.execute("丁半: 半 $5", ctx);

      expect(postMessage).toHaveBeenCalledTimes(1);
      const arg = postMessage.mock.calls[0][0] as { text: string; username: string; icon_emoji: string };
      expect(arg.text).toContain("出目: :dice-1: :dice-4:");
      expect(arg.text).toContain("合計: 5 [奇数のため 半]");
      expect(arg.text).toContain("的中 :tada: $5 -> 払戻 $10 / 軍資金 $15");
      expect(arg.text).toContain("[確定] 丁半投票券は捨てずにお持ちください。");
      expect(arg.username).toBe("公益財団法人 丁半競技連盟");
      expect(arg.icon_emoji).toBe(":atarime:");
      expect(new UserBalanceRepository(db).get("U123")).toBe(15);

      const history = new BetHistoryRepository(db).listByUser("U123");
      expect(history).toHaveLength(1);
      expect(history[0].outcome).toBe("win");
      expect(history[0].balance_after).toBe(15);
    });

    it("loses all-in and triggers the relief loan ($1 from Teiai)", async () => {
      // 1 + 1 = 2 (even) → pick 丁 wins, so pick 半 loses all-in
      mockDice(1, 1);
      const ctx = makeCtx(db, postMessage);
      await chohanMethod.execute("丁半: 半 $10", ctx);

      expect(postMessage).toHaveBeenCalledTimes(2);
      const result = postMessage.mock.calls[0][0] as { text: string; username: string };
      expect(result.text).toContain("失中 / 軍資金 $0");
      expect(result.username).toBe("公益財団法人 丁半競技連盟");

      const loan = postMessage.mock.calls[1][0] as { text: string; username: string; icon_emoji: string };
      expect(loan.text).toBe("帝愛ファイナンス株式会社 から軍資金の貸付がされました。 金:$1");
      expect(loan.username).toBe("帝愛ファイナンス株式会社");
      expect(loan.icon_emoji).toBe(":teiai_group:");

      expect(new UserBalanceRepository(db).get("U123")).toBe(1);

      const history = new BetHistoryRepository(db).listByUser("U123");
      expect(history).toHaveLength(2);
      expect(history[0].outcome).toBe("grant");
      expect(history[0].balance_after).toBe(1);
      expect(history[0].bet).toBe(0);
      expect(history[1].outcome).toBe("lose");
      expect(history[1].balance_after).toBe(0);
    });

    it("does not grant when balance stays above zero", async () => {
      mockDice(2, 2); // sum 4 (even) → pick 丁 wins
      new UserBalanceRepository(db).set("U123", 10);
      const ctx = makeCtx(db, postMessage);
      await chohanMethod.execute("丁半: 丁 $9", ctx);

      expect(postMessage).toHaveBeenCalledTimes(1);
      expect(new UserBalanceRepository(db).get("U123")).toBe(19);
    });

    it("rejects bets above balance without rolling or recording", async () => {
      new UserBalanceRepository(db).set("U123", 10);
      const ctx = makeCtx(db, postMessage);
      const result = await chohanMethod.execute("丁半: 半 $20", ctx);
      expect(result?.text).toBe("軍資金が不足しています(現在 $10)。");
      expect(postMessage).not.toHaveBeenCalled();
      expect(new UserBalanceRepository(db).get("U123")).toBe(10);
      expect(new BetHistoryRepository(db).listByUser("U123")).toHaveLength(0);
    });

    it("rejects zero bets", async () => {
      const ctx = makeCtx(db, postMessage);
      const result = await chohanMethod.execute("丁半: 半 $0", ctx);
      expect(result?.text).toBe("賭け金は$1以上で入力してください。");
      expect(postMessage).not.toHaveBeenCalled();
    });

    it("allows all-in bets equal to balance", async () => {
      mockDice(3, 3); // sum 6 (even) → pick 丁 wins
      new UserBalanceRepository(db).set("U123", 7);
      const ctx = makeCtx(db, postMessage);
      await chohanMethod.execute("丁半: 丁 $7", ctx);
      expect(new UserBalanceRepository(db).get("U123")).toBe(14);
    });
  });
});