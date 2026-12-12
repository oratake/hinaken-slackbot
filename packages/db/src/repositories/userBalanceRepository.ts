import { eq, sql } from "drizzle-orm";
import { INITIAL_BALANCE } from "@slackbot/shared";
import type { DrizzleDB } from "../types.js";
import { userBalances } from "../schema.js";

/** Users without a `user_balances` row start with this balance(値は shared のルール定数)。 */
export const DEFAULT_BALANCE = INITIAL_BALANCE;

export interface RankedBalance {
  user_id: string;
  /** 手元の残高と、ブラックジャックの卓に保留中の賭け金の合計。 */
  balance: number;
  /** うち、ブラックジャックの卓に保留中の賭け金。 */
  pending: number;
}

/** 長者番付での 1 人の位置。 */
export interface Standing {
  /** 1 始まりの順位。軍資金の行がない(まだ遊んでいない)人は null。 */
  rank: number | null;
  /** 番付に載っている人数。 */
  total: number;
  /** listAll と同じく保留中の賭け金を含む軍資金。行がなければ DEFAULT_BALANCE。 */
  balance: number;
  /** うち、ブラックジャックの卓に保留中の賭け金。 */
  pending: number;
}

export class UserBalanceRepository {
  constructor(private db: DrizzleDB) {}

  /** Returns the current balance, or DEFAULT_BALANCE if the user has no row yet. */
  get(userId: string): number {
    const row = this.db
      .select()
      .from(userBalances)
      .where(eq(userBalances.user_id, userId))
      .get();
    return row?.balance ?? DEFAULT_BALANCE;
  }

  /**
   * 軍資金の行を持つ全ユーザーを、軍資金の多い順に(同額は user_id 順)。
   * balance はブラックジャックの進行中の卓に保留している賭け金(pending)を含む。
   * 保留分はまだ本人のお金なので、手元の残高だけで並べると卓の進行中に順位が下がって見えるため。
   */
  listAll(): RankedBalance[] {
    return this.db.all<RankedBalance>(sql`
      SELECT b.user_id, b.balance + COALESCE(g.total_bet, 0) AS balance, COALESCE(g.total_bet, 0) AS pending
        FROM user_balances AS b
        LEFT JOIN blackjack_games AS g ON g.user_id = b.user_id AND g.status = 'playing'
       ORDER BY balance DESC, b.user_id ASC
    `);
  }

  /** listAll の並びでの、ユーザーの順位と軍資金。bot の「軍資金」と管理画面の個人ページで同じ定義を使う。 */
  standing(userId: string): Standing {
    const ranking = this.listAll();
    const index = ranking.findIndex((r) => r.user_id === userId);
    const me = ranking[index];
    return {
      rank: me ? index + 1 : null,
      total: ranking.length,
      balance: me?.balance ?? DEFAULT_BALANCE,
      pending: me?.pending ?? 0,
    };
  }

  /** Upserts the balance for a user. */
  set(userId: string, balance: number): void {
    this.db
      .insert(userBalances)
      .values({ user_id: userId, balance })
      .onConflictDoUpdate({ target: userBalances.user_id, set: { balance } })
      .run();
  }
}