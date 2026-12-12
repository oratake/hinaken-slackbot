import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { BlackjackGameRepository, DebtRepository, UserBalanceRepository } from "@slackbot/db";
import type { DrizzleDB } from "@slackbot/db";
import { setupTestDb, type TestDb } from "../testing/db.js";
import { borrow, makeMethodCtx as makeCtx } from "../testing/fixtures.js";
import { walletMethod } from "./wallet.js";

describe("walletMethod", () => {
  let db: DrizzleDB;
  let sqlite: TestDb["sqlite"];
  let balances: UserBalanceRepository;

  beforeEach(() => {
    ({ db, sqlite } = setupTestDb());
    balances = new UserBalanceRepository(db);
  });

  afterEach(() => {
    sqlite.close();
  });

  const run = (user = "U1") => walletMethod.execute("軍資金", makeCtx(db, user));

  describe("match", () => {
    it.each([
      "軍資金",
      " 軍資金 ",
      // 賭場ごとの旧コマンド(互換)
      "丁半: 軍資金",
      "丁半:軍資金",
      "チンチロ: 軍資金",
      "チンチロリン：軍資金",
      "BJ: 軍資金",
      "bj: 軍資金",
      "ブラックジャック: 軍資金",
    ])("%s にマッチする", (t) => {
      expect(walletMethod.match(t)).toBe(true);
    });

    it.each(["軍資金ください", "私の軍資金", "丁半: 丁 $10", "返済: 軍資金"])("%s にはマッチしない", (t) => {
      expect(walletMethod.match(t)).toBe(false);
    });
  });

  it("旧コマンドでも同じ返答を返す", async () => {
    balances.set("U1", 30);
    const now = (await run())?.text;
    const legacy = await walletMethod.execute("チンチロ: 軍資金", makeCtx(db));
    expect(legacy?.text).toBe(now);
  });

  it("まだ遊んでいない人には初期軍資金と「未参加」を出す", async () => {
    balances.set("U2", 50);
    expect(await run()).toMatchObject({
      text: "軍資金 $10 / 借金なし / 長者番付 未参加",
      username: "帝愛ファイナンス株式会社",
    });
  });

  it("軍資金・借金・順位を出す", async () => {
    balances.set("U1", 1200);
    balances.set("U2", 5000);
    balances.set("U3", 3);
    borrow(db, "U1");
    borrow(db, "U1");
    expect((await run())?.text).toBe("軍資金 $1,200 / 帝愛への借金 $2 / 長者番付 2位(3人中)");
  });

  it("返し終えた借金は出さない", async () => {
    balances.set("U1", 5);
    borrow(db, "U1");
    new DebtRepository(db).record({ user_id: "U1", channel_id: "C1", amount: 1, balance_after: 4, debt_after: 0 });
    expect((await run())?.text).toBe("軍資金 $5 / 借金なし / 長者番付 1位(1人中)");
  });

  it("BJ の卓に保留中の賭け金を軍資金と順位に含める", async () => {
    balances.set("U1", 2);
    balances.set("U2", 5);
    new BlackjackGameRepository(db).create({
      user_id: "U1",
      channel_id: "C1",
      total_bet: 8,
      table: { shoe: [], dealer: [], hands: [], activeHand: 0 },
    });
    expect((await run())?.text).toBe("軍資金 $10(うち BJ の卓に $8) / 借金なし / 長者番付 1位(2人中)");
  });
});
