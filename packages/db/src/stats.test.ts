import path from "node:path";
import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema.js";
import { betHistory, blackjackGames, chinchiroHistory, debtRepayments, userBalances } from "./schema.js";
import type { DrizzleDB } from "./types.js";
import { PlayStatsRepository } from "./repositories/playStatsRepository.js";
import { DebtRepository } from "./repositories/debtRepository.js";
import { BlackjackGameRepository } from "./repositories/blackjackGameRepository.js";
import { UserBalanceRepository } from "./repositories/userBalanceRepository.js";
import { addPendingStakes, fillDaily, jstDate, jstStartOfDay, summarizeUser } from "./stats.js";

function setupDb(): DrizzleDB {
  const db = drizzle(new Database(":memory:"), { schema });
  migrate(db, { migrationsFolder: path.resolve(import.meta.dirname, "migrations") });
  return db;
}

type ChohanRow = typeof betHistory.$inferInsert;
type ChinchiroRow = typeof chinchiroHistory.$inferInsert;
type BlackjackRow = typeof blackjackGames.$inferInsert;

function chohan(over: Partial<ChohanRow>): ChohanRow {
  return {
    user_id: "U1",
    channel_id: "C1",
    bet: 5,
    pick: "cho",
    die1: 2,
    die2: 4,
    sum: 6,
    outcome: "win",
    balance_after: 15,
    created_at: "2026-12-01T00:00:00.000Z",
    ...over,
  };
}

function chinchiro(over: Partial<ChinchiroRow>): ChinchiroRow {
  return {
    user_id: "U1",
    channel_id: "C1",
    bet: 5,
    dealer_rolls: "[[2,2,4]]",
    dealer_hand: "me",
    player_rolls: "[[4,5,6]]",
    player_hand: "shigoro",
    outcome: "win",
    delta: 10,
    balance_after: 20,
    created_at: "2026-12-01T00:00:00.000Z",
    ...over,
  };
}

/** 決着したブラックジャックの卓。 */
function blackjack(over: Partial<BlackjackRow>): BlackjackRow {
  return {
    user_id: "U1",
    channel_id: "C1",
    message_ts: "1.1",
    status: "finished",
    shoe: "[]",
    dealer_cards: '[{"rank":"10","suit":"S"},{"rank":"7","suit":"H"}]',
    hands: '[{"cards":[{"rank":"10","suit":"D"},{"rank":"9","suit":"C"}],"bet":5,"doubled":false,"splitAces":false,"fromSplit":false,"status":"stood"}]',
    total_bet: 5,
    payout: 10,
    delta: 5,
    balance_after: 15,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:05:00.000Z",
    ...over,
  };
}

describe("PlayStatsRepository", () => {
  let db: DrizzleDB;
  let repo: PlayStatsRepository;

  beforeEach(() => {
    db = setupDb();
    repo = new PlayStatsRepository(db);
  });

  it("丁半の delta を勝ち +bet / 負け -bet / 貸付は貸付後の残高で求める", () => {
    db.insert(betHistory)
      .values([
        chohan({ outcome: "win", bet: 5, balance_after: 15, created_at: "2026-12-01T00:00:00.000Z" }),
        chohan({ outcome: "lose", bet: 15, balance_after: 0, created_at: "2026-12-01T00:01:00.000Z" }),
        chohan({ outcome: "grant", bet: 0, balance_after: 1, created_at: "2026-12-01T00:01:00.000Z" }),
      ])
      .run();
    const plays = repo.listByUser("U1");
    expect(plays.map((p) => [p.game, p.outcome, p.delta])).toEqual([
      ["chohan", "win", 5],
      ["chohan", "lose", -15],
      ["chohan", "grant", 1],
    ]);
  });

  it("2 つのテーブルを時刻順に連結し、ユーザーで絞り込む", () => {
    db.insert(betHistory).values(chohan({ created_at: "2026-12-01T00:02:00.000Z" })).run();
    db.insert(chinchiroHistory).values(chinchiro({ created_at: "2026-12-01T00:01:00.000Z" })).run();
    db.insert(chinchiroHistory).values(chinchiro({ user_id: "U2" })).run();
    const plays = repo.listByUser("U1");
    expect(plays.map((p) => p.game)).toEqual(["chinchiro", "chohan"]);
    expect(plays[0]).toMatchObject({ player_hand: "shigoro", pick: null });
    expect(plays[1]).toMatchObject({ pick: "cho", dealer_hand: null });
  });

  it("ブラックジャックは決着した卓だけを、決着した時刻・増減の符号で勝負に数える", () => {
    db.insert(blackjackGames)
      .values([
        blackjack({ delta: 5 }),
        blackjack({ total_bet: 4, payout: 4, delta: 0, balance_after: 15, updated_at: "2026-12-01T00:06:00.000Z" }),
        blackjack({ status: "playing", payout: null, delta: null, balance_after: null, updated_at: "2026-12-01T00:07:00.000Z" }),
      ])
      .run();
    const plays = repo.listByUser("U1");
    expect(plays.map((p) => [p.game, p.outcome, p.bet, p.delta, p.created_at])).toEqual([
      ["blackjack", "win", 5, 5, "2026-12-01T00:05:00.000Z"],
      ["blackjack", "draw", 4, 0, "2026-12-01T00:06:00.000Z"],
    ]);
    expect(plays[0].player_cards).toContain('"rank":"9"');
    expect(plays[0].dealer_cards).toContain('"rank":"7"');
    expect(plays[0]).toMatchObject({ pick: null, player_hand: null });
  });

  it("ブラックジャックの貸付は勝負の後ろに $1 の貸付の行として並ぶ", () => {
    db.insert(blackjackGames)
      .values(blackjack({ total_bet: 10, payout: 0, delta: -10, balance_after: 0, granted: true }))
      .run();
    const plays = repo.listByUser("U1");
    expect(plays.map((p) => [p.outcome, p.delta, p.balance_after])).toEqual([
      ["lose", -10, 0],
      ["grant", 1, 1],
    ]);
    expect(repo.kpi(new Date("2026-11-01T00:00:00.000Z"))).toMatchObject({ totalPlays: 1, grantCount: 1 });
    expect(summarizeUser(plays).stats.blackjack).toMatchObject({ plays: 1, losses: 1, net: -10, grants: 1 });
  });

  it("KPI は貸付を勝負に数えず、アクティブ人数は期間内だけを数える", () => {
    db.insert(betHistory)
      .values([
        chohan({ user_id: "U1", created_at: "2026-12-09T00:00:00.000Z" }),
        chohan({ user_id: "U1", outcome: "grant", bet: 0, balance_after: 1, created_at: "2026-12-09T00:00:00.000Z" }),
        chohan({ user_id: "U2", created_at: "2026-11-01T00:00:00.000Z" }),
      ])
      .run();
    db.insert(chinchiroHistory).values(chinchiro({ user_id: "U3", created_at: "2026-12-08T00:00:00.000Z" })).run();
    db.insert(userBalances)
      .values([
        { user_id: "U1", balance: 1 },
        { user_id: "U2", balance: 15 },
        { user_id: "U3", balance: 20 },
      ])
      .run();
    expect(repo.kpi(new Date("2026-12-03T00:00:00.000Z"))).toEqual({
      totalPlays: 3,
      activeUsers: 2,
      grantCount: 1,
      totalBalance: 36,
      totalUsers: 3,
    });
  });

  it("空の DB でも KPI は 0 を返す", () => {
    expect(repo.kpi(new Date())).toEqual({
      totalPlays: 0,
      activeUsers: 0,
      grantCount: 0,
      totalBalance: 0,
      totalUsers: 0,
    });
  });

  it("日別件数は日本時間の日付で数える", () => {
    db.insert(betHistory)
      .values([
        // JST 12/2 08:59
        chohan({ created_at: "2026-12-01T23:59:00.000Z" }),
        // JST 12/1 23:59
        chohan({ created_at: "2026-12-01T14:59:00.000Z" }),
      ])
      .run();
    db.insert(chinchiroHistory).values(chinchiro({ created_at: "2026-12-01T15:00:00.000Z" })).run();
    expect(repo.dailyCounts(new Date("2026-11-01T00:00:00.000Z"))).toEqual([
      { date: "2026-12-01", game: "chohan", count: 1 },
      { date: "2026-12-02", game: "chinchiro", count: 1 },
      { date: "2026-12-02", game: "chohan", count: 1 },
    ]);
  });

  it("大勝負は増減額の絶対値が大きい順で、貸付を含まない", () => {
    db.insert(betHistory)
      .values([
        chohan({ outcome: "lose", bet: 30, balance_after: 0 }),
        chohan({ outcome: "grant", bet: 0, balance_after: 100 }),
      ])
      .run();
    db.insert(chinchiroHistory)
      .values([chinchiro({ delta: 50 }), chinchiro({ delta: -10, outcome: "lose" })])
      .run();
    expect(repo.bigGames(new Date("2026-11-01T00:00:00.000Z"), 2).map((p) => p.delta)).toEqual([50, -30]);
  });
});

describe("DebtRepository", () => {
  let db: DrizzleDB;
  let repo: DebtRepository;

  beforeEach(() => {
    db = setupDb();
    repo = new DebtRepository(db);
  });

  it("3 ゲームの貸付(ブラックジャックの granted を含む)を借入額に数える", () => {
    db.insert(betHistory)
      .values([
        chohan({ outcome: "lose", bet: 10, balance_after: 0 }),
        chohan({ outcome: "grant", bet: 0, balance_after: 1 }),
      ])
      .run();
    db.insert(chinchiroHistory)
      .values([
        chinchiro({ outcome: "lose", delta: -1, balance_after: 0 }),
        chinchiro({ outcome: "grant", delta: 1, balance_after: 1 }),
        chinchiro({ user_id: "U2", outcome: "grant", delta: 1, balance_after: 1 }),
      ])
      .run();
    db.insert(blackjackGames)
      .values([
        blackjack({ total_bet: 1, payout: 0, delta: -1, balance_after: 0, granted: true }),
        // 進行中の卓は数えない
        blackjack({ status: "playing", payout: null, delta: null, balance_after: null, granted: false }),
      ])
      .run();

    expect(repo.summary("U1")).toEqual({ borrowed: 3, repaid: 0, outstanding: 3 });
    expect(repo.summary("U2")).toEqual({ borrowed: 1, repaid: 0, outstanding: 1 });
    expect(repo.summary("U3")).toEqual({ borrowed: 0, repaid: 0, outstanding: 0 });
  });

  it("返済を引いた残りの額を返し、返済履歴は古い順", () => {
    db.insert(chinchiroHistory)
      .values([1, 2, 3].map(() => chinchiro({ outcome: "grant", delta: 1, balance_after: 1 })))
      .run();
    db.insert(debtRepayments)
      .values([
        { user_id: "U1", channel_id: "C1", amount: 1, balance_after: 9, debt_after: 1, created_at: "2026-12-03T00:00:00.000Z" },
        { user_id: "U1", channel_id: "C1", amount: 1, balance_after: 20, debt_after: 2, created_at: "2026-12-02T00:00:00.000Z" },
      ])
      .run();

    expect(repo.summary("U1")).toEqual({ borrowed: 3, repaid: 2, outstanding: 1 });
    expect(repo.outstanding("U1")).toBe(1);
    expect(repo.listByUser("U1").map((r) => r.debt_after)).toEqual([2, 1]);
    expect(repo.summary()).toEqual({ borrowed: 3, repaid: 2, outstanding: 1 });
  });

  it("record は時刻を付けて 1 行記録する", () => {
    const row = repo.record({ user_id: "U1", channel_id: "C1", amount: 2, balance_after: 8, debt_after: 0 });
    expect(row).toMatchObject({ amount: 2, balance_after: 8, debt_after: 0 });
    expect(row.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(repo.summary("U1").repaid).toBe(2);
  });
});

describe("ブラックジャックの卓に保留中の賭け金 (#22)", () => {
  let db: DrizzleDB;

  beforeEach(() => {
    db = setupDb();
  });

  /** 進行中の卓。賭け金は残高から引いて保留している。 */
  function playing(over: Partial<BlackjackRow>): BlackjackRow {
    return blackjack({ status: "playing", payout: null, delta: null, balance_after: null, ...over });
  }

  it("長者番付と KPI の軍資金は、進行中の卓の保留額を含めて数える", () => {
    db.insert(userBalances)
      .values([
        { user_id: "U1", balance: 5 },
        { user_id: "U2", balance: 10 },
      ])
      .run();
    // U1 は $10 を卓に保留中なので、手元 $5 + 保留 $10 = $15 で U2 より上
    db.insert(blackjackGames)
      .values([playing({ user_id: "U1", total_bet: 10 }), blackjack({ user_id: "U2", total_bet: 4 })])
      .run();
    expect(new UserBalanceRepository(db).listAll()).toEqual([
      { user_id: "U1", balance: 15, pending: 10 },
      { user_id: "U2", balance: 10, pending: 0 },
    ]);
    expect(new PlayStatsRepository(db).kpi(new Date()).totalBalance).toBe(25);
  });

  it("卓の保留期間は、進行中なら終わりが null", () => {
    db.insert(blackjackGames)
      .values([
        blackjack({ created_at: "2026-12-01T00:00:00.000Z", updated_at: "2026-12-01T00:05:00.000Z", total_bet: 4 }),
        playing({ created_at: "2026-12-02T00:00:00.000Z", updated_at: "2026-12-02T00:01:00.000Z", total_bet: 6 }),
        blackjack({ user_id: "U2" }),
      ])
      .run();
    expect(new BlackjackGameRepository(db).stakeWindows("U1")).toEqual([
      { opened_at: "2026-12-01T00:00:00.000Z", closed_at: "2026-12-01T00:05:00.000Z", stake: 4 },
      { opened_at: "2026-12-02T00:00:00.000Z", closed_at: null, stake: 6 },
    ]);
  });

  it("卓が開いていた間の丁半・チンチロ・返済の残高に保留額を足し、卓そのものの行には足さない", () => {
    // 手元 $10 から $5 を卓に保留し、残りの $5 を丁半に全額賭けて勝った
    db.insert(blackjackGames)
      .values(blackjack({ created_at: "2026-12-01T00:00:00.000Z", updated_at: "2026-12-01T00:05:00.000Z", total_bet: 5, payout: 15, delta: 10, balance_after: 25 }))
      .run();
    db.insert(betHistory)
      .values([
        chohan({ bet: 5, balance_after: 10, created_at: "2026-12-01T00:01:00.000Z" }),
        chohan({ bet: 5, balance_after: 30, created_at: "2026-12-01T00:06:00.000Z" }),
      ])
      .run();
    const windows = new BlackjackGameRepository(db).stakeWindows("U1");
    const plays = addPendingStakes(new PlayStatsRepository(db).listByUser("U1"), windows, (p) => p.game === "blackjack");
    expect(plays.map((p) => [p.game, p.balance_after])).toEqual([
      ["chohan", 15],
      ["blackjack", 25],
      ["chohan", 30],
    ]);
    // 保留を足し戻すと、丁半の直前の軍資金は $10 なので全額勝負ではない
    expect(summarizeUser(plays).style.allIn.plays).toBe(0);
    expect(summarizeUser(plays).balanceHistory.map((b) => b.balance)).toEqual([10, 15, 25, 30]);

    const repayments = [{ amount: 1, balance_after: 2, created_at: "2026-12-01T00:02:00.000Z" }];
    expect(addPendingStakes(repayments, windows)).toEqual([{ amount: 1, balance_after: 7, created_at: "2026-12-01T00:02:00.000Z" }]);
  });
});

describe("summarizeUser", () => {
  it("返済は軍資金の推移にだけ時刻順で入り、成績とクセには入らない", () => {
    const db = setupDb();
    db.insert(betHistory)
      .values([
        chohan({ outcome: "lose", bet: 10, balance_after: 0, created_at: "2026-12-01T00:00:00.000Z" }),
        chohan({ outcome: "grant", bet: 0, balance_after: 1, created_at: "2026-12-01T00:00:00.000Z" }),
        chohan({ outcome: "win", bet: 1, balance_after: 2, created_at: "2026-12-01T00:02:00.000Z" }),
      ])
      .run();
    const plays = new PlayStatsRepository(db).listByUser("U1");
    const repayments = [{ amount: 1, balance_after: 1, created_at: "2026-12-01T00:03:00.000Z" }];

    const withRepay = summarizeUser(plays, repayments);
    const without = summarizeUser(plays);

    expect(withRepay.balanceHistory).toEqual([
      { at: "2026-12-01T00:00:00.000Z", balance: 10 },
      { at: "2026-12-01T00:00:00.000Z", balance: 0 },
      { at: "2026-12-01T00:00:00.000Z", balance: 1 },
      { at: "2026-12-01T00:02:00.000Z", balance: 2 },
      { at: "2026-12-01T00:03:00.000Z", balance: 1 },
    ]);
    expect(withRepay.stats).toEqual(without.stats);
    expect(withRepay.style).toEqual(without.style);
  });

  it("勝負の間に入った返済も時刻順に並ぶ", () => {
    const db = setupDb();
    db.insert(chinchiroHistory)
      .values([
        chinchiro({ outcome: "win", delta: 10, balance_after: 20, created_at: "2026-12-01T00:00:00.000Z" }),
        chinchiro({ outcome: "lose", delta: -5, balance_after: 12, created_at: "2026-12-01T00:02:00.000Z" }),
      ])
      .run();
    const plays = new PlayStatsRepository(db).listByUser("U1");
    const s = summarizeUser(plays, [{ amount: 3, balance_after: 17, created_at: "2026-12-01T00:01:00.000Z" }]);
    expect(s.balanceHistory.map((p) => p.balance)).toEqual([10, 20, 17, 12]);
  });

  it("ゲーム別に勝敗と収支をまとめ、貸付は勝負に数えない", () => {
    const db = setupDb();
    db.insert(betHistory)
      .values([
        chohan({ pick: "cho", outcome: "win", bet: 5, balance_after: 15, created_at: "2026-12-01T00:00:00.000Z" }),
        chohan({ pick: "han", outcome: "lose", bet: 15, balance_after: 0, created_at: "2026-12-01T00:01:00.000Z" }),
        chohan({ pick: "han", outcome: "grant", bet: 0, balance_after: 1, created_at: "2026-12-01T00:01:00.000Z" }),
      ])
      .run();
    db.insert(chinchiroHistory)
      .values([
        chinchiro({ outcome: "win", delta: 2, balance_after: 3, player_hand: "shigoro", created_at: "2026-12-01T00:02:00.000Z" }),
        chinchiro({ outcome: "draw", delta: 0, balance_after: 3, player_hand: "me", created_at: "2026-12-01T00:03:00.000Z" }),
        chinchiro({ outcome: "lose", delta: -3, balance_after: 0, player_hand: "", created_at: "2026-12-01T00:04:00.000Z" }),
      ])
      .run();

    const s = summarizeUser(new PlayStatsRepository(db).listByUser("U1"));

    expect(s.stats.chohan).toEqual({
      plays: 2,
      wins: 1,
      losses: 1,
      draws: 0,
      winRate: 0.5,
      net: -10,
      biggestWin: 5,
      biggestLoss: 15,
      grants: 1,
    });
    expect(s.stats.chinchiro).toMatchObject({ plays: 3, wins: 1, losses: 1, draws: 1, net: -1, grants: 0 });
    expect(s.stats.total).toMatchObject({ plays: 5, wins: 2, net: -11, grants: 1 });
    expect(s.chohanPicks).toEqual({ cho: { plays: 1, wins: 1 }, han: { plays: 1, wins: 0 } });
    // 先頭は最初の勝負の直前(初期値 $10)
    expect(s.balanceHistory.map((p) => p.balance)).toEqual([10, 15, 0, 1, 3, 3, 0]);
  });

  it("賭け方・連勝・最高額・時間帯をまとめる(貸付は数えない)", () => {
    const db = setupDb();
    db.insert(betHistory)
      .values([
        // 日本時間 9 時台。$10 から 5 を賭けて勝ち → 15
        chohan({ outcome: "win", bet: 5, balance_after: 15, created_at: "2026-12-01T00:00:00.000Z" }),
        // 全額 15 を賭けて勝ち → 30(最高額)
        chohan({ outcome: "win", bet: 15, balance_after: 30, created_at: "2026-12-01T00:10:00.000Z" }),
        // 日本時間 21 時台。全額 30 を賭けて負け → 0
        chohan({ outcome: "lose", bet: 30, balance_after: 0, created_at: "2026-12-01T12:00:00.000Z" }),
        chohan({ outcome: "grant", bet: 0, balance_after: 1, created_at: "2026-12-01T12:01:00.000Z" }),
      ])
      .run();
    db.insert(chinchiroHistory)
      .values([
        // 1 を賭けて負け → 0(連敗 2。間の貸付では途切れない)
        chinchiro({ outcome: "lose", bet: 1, delta: -1, balance_after: 0, created_at: "2026-12-01T12:02:00.000Z" }),
      ])
      .run();

    const { style } = summarizeUser(new PlayStatsRepository(db).listByUser("U1"));

    expect(style.avgBet).toBe((5 + 15 + 30 + 1) / 4);
    expect(style.avgBetRatio).toBeCloseTo((0.5 + 1 + 1 + 1) / 4);
    expect(style.allIn).toEqual({ plays: 3, wins: 1 });
    expect(style.longestWinStreak).toBe(2);
    expect(style.longestLoseStreak).toBe(2);
    expect(style.peak).toEqual({ at: "2026-12-01T00:10:00.000Z", balance: 30 });
    expect(style.hourly[9]).toBe(2);
    expect(style.hourly[21]).toBe(2);
    expect(style.hourly.reduce((a, b) => a + b, 0)).toBe(4);
  });

  it("引き分けで連勝が途切れる", () => {
    const db = setupDb();
    db.insert(chinchiroHistory)
      .values([
        chinchiro({ outcome: "win", delta: 5, balance_after: 15, created_at: "2026-12-01T00:00:00.000Z" }),
        chinchiro({ outcome: "draw", delta: 0, balance_after: 15, created_at: "2026-12-01T00:01:00.000Z" }),
        chinchiro({ outcome: "win", delta: 5, balance_after: 20, created_at: "2026-12-01T00:02:00.000Z" }),
      ])
      .run();
    const { style } = summarizeUser(new PlayStatsRepository(db).listByUser("U1"));
    expect(style.longestWinStreak).toBe(1);
  });

  it("履歴がなければ勝率や平均は null", () => {
    const s = summarizeUser([]);
    expect(s.stats.total.winRate).toBeNull();
    expect(s.balanceHistory).toEqual([]);
    expect(s.style).toMatchObject({ avgBet: null, avgBetRatio: null, peak: null, longestWinStreak: 0 });
  });
});

describe("fillDaily", () => {
  it("勝負のない日を 0 で埋め、日本時間の今日までを古い順に返す", () => {
    // JST 2026-12-10 08:00
    const now = new Date("2026-12-09T23:00:00.000Z");
    expect(jstDate(now)).toBe("2026-12-10");
    expect(jstStartOfDay("2026-12-10").toISOString()).toBe("2026-12-09T15:00:00.000Z");
    expect(fillDaily([{ date: "2026-12-09", game: "chinchiro", count: 4 }], 3, now)).toEqual([
      { date: "2026-12-08", chohan: 0, chinchiro: 0, blackjack: 0 },
      { date: "2026-12-09", chohan: 0, chinchiro: 4, blackjack: 0 },
      { date: "2026-12-10", chohan: 0, chinchiro: 0, blackjack: 0 },
    ]);
  });
});
