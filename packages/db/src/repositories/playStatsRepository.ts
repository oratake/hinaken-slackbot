import { sql, type SQL } from "drizzle-orm";
import type { DrizzleDB } from "../types.js";

export type GameId = "chohan" | "chinchiro";
export type PlayOutcome = "win" | "lose" | "draw" | "grant";

/**
 * 丁半(bet_history)とチンチロ(chinchiro_history)の 1 行を共通の形にそろえたもの。
 * outcome = "grant" は帝愛ファイナンスの貸付で、勝負ではない。
 */
export interface Play {
  game: GameId;
  id: number;
  user_id: string;
  channel_id: string;
  bet: number;
  outcome: PlayOutcome;
  /** ユーザーから見た軍資金の増減。 */
  delta: number;
  balance_after: number;
  created_at: string;
  /** 丁半のみ。 */
  pick: "cho" | "han" | null;
  die1: number | null;
  die2: number | null;
  sum: number | null;
  /** チンチロのみ。親の役で決着した回の player_hand は ""。 */
  dealer_hand: string | null;
  player_hand: string | null;
}

/**
 * 2 つの履歴テーブルを Play の形で縦に連結するサブクエリ。
 *
 * 丁半は delta 列を持たないので、勝ち +bet / 負け -bet で求める。
 * 貸付の行は、貸付前の残高が必ず $0 なので balance_after がそのまま貸付額になる。
 */
const PLAYS = sql`(
  SELECT 'chohan' AS game, id, user_id, channel_id, bet, outcome,
         CASE outcome WHEN 'win' THEN bet WHEN 'lose' THEN -bet ELSE balance_after END AS delta,
         balance_after, created_at,
         pick, die1, die2, sum, NULL AS dealer_hand, NULL AS player_hand
    FROM bet_history
  UNION ALL
  SELECT 'chinchiro' AS game, id, user_id, channel_id, bet, outcome,
         delta,
         balance_after, created_at,
         NULL AS pick, NULL AS die1, NULL AS die2, NULL AS sum, dealer_hand, player_hand
    FROM chinchiro_history
)`;

/** 日本時間の日付(YYYY-MM-DD)。created_at は UTC の ISO 文字列。 */
const JST_DATE = sql`date(created_at, '+9 hours')`;

export interface PlayKpi {
  /** 貸付を除いた勝負の数。 */
  totalPlays: number;
  /** 期間内に 1 回でも勝負したユーザーの数。 */
  activeUsers: number;
  /** 全ユーザーの軍資金の合計。 */
  totalBalance: number;
  /** 軍資金の行を持つユーザーの数。 */
  totalUsers: number;
  /** 帝愛ファイナンスの貸付回数。 */
  grantCount: number;
}

export interface DailyPlayCount {
  /** 日本時間の日付 YYYY-MM-DD。 */
  date: string;
  game: GameId;
  count: number;
}

export class PlayStatsRepository {
  constructor(private db: DrizzleDB) {}

  private plays(where: SQL, orderLimit: SQL): Play[] {
    return this.db.all<Play>(sql`SELECT * FROM ${PLAYS} AS p WHERE ${where} ${orderLimit}`);
  }

  /** activeSince 以降に勝負したユーザー数を含む KPI。 */
  kpi(activeSince: Date): PlayKpi {
    const since = activeSince.toISOString();
    const plays = this.db.get<{ totalPlays: number; activeUsers: number; grantCount: number }>(sql`
      SELECT
        COALESCE(SUM(outcome <> 'grant'), 0) AS totalPlays,
        COUNT(DISTINCT CASE WHEN outcome <> 'grant' AND created_at >= ${since} THEN user_id END) AS activeUsers,
        COALESCE(SUM(outcome = 'grant'), 0) AS grantCount
      FROM ${PLAYS} AS p
    `);
    const balances = this.db.get<{ totalBalance: number; totalUsers: number }>(sql`
      SELECT COALESCE(SUM(balance), 0) AS totalBalance, COUNT(*) AS totalUsers FROM user_balances
    `);
    return { ...plays, ...balances };
  }

  /** since 以降の勝負数を、日本時間の日付とゲームごとに数える(勝負のない日は返らない)。 */
  dailyCounts(since: Date): DailyPlayCount[] {
    return this.db.all<DailyPlayCount>(sql`
      SELECT ${JST_DATE} AS date, game, COUNT(*) AS count
        FROM ${PLAYS} AS p
       WHERE outcome <> 'grant' AND created_at >= ${since.toISOString()}
       GROUP BY date, game
       ORDER BY date
    `);
  }

  /** since 以降の勝負のうち、増減額の絶対値が大きいもの。 */
  bigGames(since: Date, limit: number): Play[] {
    return this.plays(
      sql`outcome <> 'grant' AND created_at >= ${since.toISOString()}`,
      sql`ORDER BY abs(delta) DESC, created_at DESC LIMIT ${limit}`,
    );
  }

  /** 新しい順の勝負(貸付を除く)。 */
  recent(limit: number): Play[] {
    return this.plays(sql`outcome <> 'grant'`, sql`ORDER BY created_at DESC, id DESC LIMIT ${limit}`);
  }

  /** ユーザーの全履歴(貸付を含む)を古い順に返す。 */
  listByUser(userId: string): Play[] {
    return this.plays(sql`user_id = ${userId}`, sql`ORDER BY created_at ASC, id ASC`);
  }
}
