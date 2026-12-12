import { sql, type SQL } from "drizzle-orm";
import type { DrizzleDB } from "../types.js";

export type GameId = "chohan" | "chinchiro" | "blackjack";
export type PlayOutcome = "win" | "lose" | "draw" | "grant";

/**
 * 丁半(bet_history)・チンチロ(chinchiro_history)・ブラックジャック(blackjack_games)の 1 行を
 * 共通の形にそろえたもの。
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
  /** ブラックジャックのみ。各ハンドとディーラーの札(JSON 文字列)。 */
  player_cards: string | null;
  dealer_cards: string | null;
}

/**
 * 3 つの履歴テーブルを Play の形で縦に連結するサブクエリ。
 *
 * 丁半は delta 列を持たないので、勝ち +bet / 負け -bet で求める。
 * 貸付の行は、貸付前の残高が必ず $0 なので balance_after がそのまま貸付額になる。
 *
 * ブラックジャックは決着した卓だけを数え、時刻は決着した時刻(updated_at)にする。
 * 賭け金はダブル・スプリットの追加分を含む総額で、勝敗は全ハンドを合わせた増減の符号で決める。
 * 貸付は卓の行に granted として持つので、貸付の行を別に起こす(額は bot と同じ $1)。
 */
export const PLAYS = sql`(
  SELECT 'chohan' AS game, id, user_id, channel_id, bet, outcome,
         CASE outcome WHEN 'win' THEN bet WHEN 'lose' THEN -bet ELSE balance_after END AS delta,
         balance_after, created_at,
         pick, die1, die2, sum, NULL AS dealer_hand, NULL AS player_hand,
         NULL AS player_cards, NULL AS dealer_cards
    FROM bet_history
  UNION ALL
  SELECT 'chinchiro' AS game, id, user_id, channel_id, bet, outcome,
         delta,
         balance_after, created_at,
         NULL AS pick, NULL AS die1, NULL AS die2, NULL AS sum, dealer_hand, player_hand,
         NULL AS player_cards, NULL AS dealer_cards
    FROM chinchiro_history
  UNION ALL
  SELECT 'blackjack' AS game, id, user_id, channel_id, total_bet AS bet,
         CASE WHEN delta > 0 THEN 'win' WHEN delta < 0 THEN 'lose' ELSE 'draw' END AS outcome,
         delta,
         balance_after, updated_at AS created_at,
         NULL AS pick, NULL AS die1, NULL AS die2, NULL AS sum, NULL AS dealer_hand, NULL AS player_hand,
         hands AS player_cards, dealer_cards
    FROM blackjack_games
   WHERE status = 'finished'
  UNION ALL
  SELECT 'blackjack' AS game, id, user_id, channel_id, 0 AS bet, 'grant' AS outcome,
         1 AS delta,
         1 AS balance_after, updated_at AS created_at,
         NULL AS pick, NULL AS die1, NULL AS die2, NULL AS sum, NULL AS dealer_hand, NULL AS player_hand,
         NULL AS player_cards, NULL AS dealer_cards
    FROM blackjack_games
   WHERE status = 'finished' AND granted = 1
)`;

/** 日本時間の日付(YYYY-MM-DD)。created_at は UTC の ISO 文字列。 */
const JST_DATE = sql`date(created_at, '+9 hours')`;

export interface PlayKpi {
  /** 貸付を除いた勝負の数。 */
  totalPlays: number;
  /** 期間内に 1 回でも勝負したユーザーの数。 */
  activeUsers: number;
  /** 全ユーザーの軍資金の合計(ブラックジャックの卓に保留中の賭け金を含む)。 */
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
    // 軍資金にはブラックジャックの進行中の卓に保留している賭け金も含める(長者番付と同じ)
    const balances = this.db.get<{ totalBalance: number; totalUsers: number }>(sql`
      SELECT COALESCE(SUM(balance), 0)
             + (SELECT COALESCE(SUM(total_bet), 0) FROM blackjack_games WHERE status = 'playing') AS totalBalance,
             COUNT(*) AS totalUsers
        FROM user_balances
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
    // ブラックジャックの貸付は同じ卓の勝負と時刻・id が同じなので、勝負の後に並べる
    return this.plays(sql`user_id = ${userId}`, sql`ORDER BY created_at ASC, id ASC, outcome = 'grant' ASC`);
  }
}
