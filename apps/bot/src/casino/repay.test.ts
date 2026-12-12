import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@slackbot/db";
import { BlackjackGameRepository, DebtRepository, UserBalanceRepository, chinchiroHistory } from "@slackbot/db";
import type { DrizzleDB } from "@slackbot/db";
import type { MethodContext } from "../method.js";
import { repayMethod } from "./repay.js";

const MIGRATIONS = path.resolve(import.meta.dirname, "../../../../packages/db/src/migrations");

function setupDb() {
  const sqlite = new Database(":memory:");
  for (const file of fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    sqlite.exec(fs.readFileSync(path.join(MIGRATIONS, file), "utf8"));
  }
  return { db: drizzle(sqlite, { schema }), sqlite };
}

function makeCtx(db: DrizzleDB): MethodContext {
  return {
    event: { type: "message", text: "", user: "U1", channel: "C1" },
    client: {},
    db,
  } as unknown as MethodContext;
}

/** チンチロの貸付を n 回分入れて、借金を $n にする。 */
function borrow(db: DrizzleDB, n: number) {
  for (let i = 0; i < n; i++) {
    db.insert(chinchiroHistory)
      .values({
        user_id: "U1",
        channel_id: "C1",
        bet: 0,
        dealer_rolls: "[]",
        dealer_hand: "",
        player_rolls: "[]",
        player_hand: "",
        outcome: "grant",
        delta: 1,
        balance_after: 1,
        created_at: "2026-12-01T00:00:00.000Z",
      })
      .run();
  }
}

describe("repayMethod", () => {
  let db: DrizzleDB;
  let sqlite: Database.Database;
  let balances: UserBalanceRepository;
  let debts: DebtRepository;

  beforeEach(() => {
    ({ db, sqlite } = setupDb());
    balances = new UserBalanceRepository(db);
    debts = new DebtRepository(db);
  });

  afterEach(() => {
    sqlite.close();
  });

  const run = (text: string) => repayMethod.execute(text, makeCtx(db));

  describe("match", () => {
    it("返済コマンドに一致する", () => {
      expect(repayMethod.match("返済: $10")).toBe(true);
      expect(repayMethod.match("返済：$ 10")).toBe(true);
      expect(repayMethod.match(" 返済:$3 ")).toBe(true);
    });

    it("それ以外には一致しない", () => {
      expect(repayMethod.match("返済: 10")).toBe(false);
      expect(repayMethod.match("返済: $-1")).toBe(false);
      expect(repayMethod.match("返済")).toBe(false);
    });
  });

  it("返済すると軍資金と借金が減り、履歴に残る", async () => {
    borrow(db, 5);
    balances.set("U1", 20);

    const result = await run("返済: $3");

    expect(result).toMatchObject({ username: "帝愛ファイナンス株式会社", iconEmoji: ":teiai_group:" });
    expect(result?.text).toBe("返済を受け付けました。 金:$3 / 残りの借金 $2 / 軍資金 $17");
    expect(balances.get("U1")).toBe(17);
    expect(debts.summary("U1")).toEqual({ borrowed: 5, repaid: 3, outstanding: 2 });
    expect(debts.listByUser("U1")).toMatchObject([{ channel_id: "C1", amount: 3, balance_after: 17, debt_after: 2 }]);
  });

  it("完済したら完済と伝える", async () => {
    borrow(db, 2);
    balances.set("U1", 10);

    const result = await run("返済: $2");

    expect(result?.text).toContain("残りの借金 $0");
    expect(result?.text).toContain("完済です。");
    expect(debts.outstanding("U1")).toBe(0);
  });

  it("借金がなければ断る", async () => {
    balances.set("U1", 10);
    expect((await run("返済: $1"))?.text).toBe("借金はありません。");
    expect(balances.get("U1")).toBe(10);
  });

  it("借金を超える額は断って、今の借金額を伝える", async () => {
    borrow(db, 3);
    balances.set("U1", 100);

    expect((await run("返済: $4"))?.text).toBe("借金は $3 です。それ以下の額を指定してください。");
    expect(balances.get("U1")).toBe(100);
    expect(debts.listByUser("U1")).toEqual([]);
  });

  it("手持ちが $1 を割る額は断って、返済できる上限を伝える", async () => {
    borrow(db, 5);
    balances.set("U1", 4);

    expect((await run("返済: $4"))?.text).toBe(
      "返済後も軍資金を $1 以上残してください(いま返済できるのは最大 $3)。"
    );
    expect(balances.get("U1")).toBe(4);

    // ちょうど $1 残る額なら通る
    expect((await run("返済: $3"))?.text).toContain("軍資金 $1");
  });

  it("軍資金が $1 しかなければ返済できない", async () => {
    borrow(db, 5);
    balances.set("U1", 1);
    expect((await run("返済: $1"))?.text).toBe(
      "返済後も軍資金を $1 以上残してください(いまの軍資金 $1 では返済できません)。"
    );
  });

  it("$0 の指定は断る", async () => {
    borrow(db, 5);
    balances.set("U1", 10);
    expect((await run("返済: $0"))?.text).toBe("返済額は$1以上で入力してください。");
    expect(balances.get("U1")).toBe(10);
  });

  it("ブラックジャックの卓の進行中は、保留中の賭け金を返済に回さない", async () => {
    borrow(db, 5);
    // 軍資金 $10 から $8 を賭けて卓を開いた状態(残高は保留後の $2)
    balances.set("U1", 2);
    new BlackjackGameRepository(db).create({
      user_id: "U1",
      channel_id: "C1",
      total_bet: 8,
      table: { shoe: [], dealer: [], hands: [], activeHand: 0 },
    });

    expect((await run("返済: $2"))?.text).toBe(
      "返済後も軍資金を $1 以上残してください(いま返済できるのは最大 $1)。"
    );
    expect((await run("返済: $1"))?.text).toContain("軍資金 $1");
  });
});
