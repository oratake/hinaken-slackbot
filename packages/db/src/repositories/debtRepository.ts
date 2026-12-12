import { asc, eq, sql } from "drizzle-orm";
import type { DrizzleDB } from "../types.js";
import { debtRepayments, type DebtRepaymentRow } from "../schema.js";
import { PLAYS } from "./playStatsRepository.js";

export interface DebtRepaymentEntry {
  user_id: string;
  channel_id: string;
  amount: number;
  /** 返済後の軍資金。 */
  balance_after: number;
  /** 返済後の借金額。 */
  debt_after: number;
}

export interface DebtSummary {
  /** これまでに借りた額(3 ゲームの貸付の合計)。 */
  borrowed: number;
  /** これまでに返した額。 */
  repaid: number;
  /** 残りの借金(borrowed - repaid)。 */
  outstanding: number;
}

/**
 * 帝愛ファイナンスの借金。
 *
 * 借入額は丁半・チンチロ・ブラックジャックの貸付記録(outcome = 'grant')から都度集計し、
 * 返済は debt_repayments に 1 返済 1 行で記録する。借金額は保存せず、借入 − 返済で求める。
 */
export class DebtRepository {
  constructor(private db: DrizzleDB) {}

  /** 貸付の合計。 */
  borrowed(userId: string): number {
    const row = this.db.get<{ total: number }>(sql`
      SELECT COALESCE(SUM(delta), 0) AS total FROM ${PLAYS} AS p WHERE outcome = 'grant' AND user_id = ${userId}
    `);
    return row?.total ?? 0;
  }

  /** 返済の合計。 */
  repaid(userId: string): number {
    const row = this.db.get<{ total: number }>(sql`
      SELECT COALESCE(SUM(amount), 0) AS total FROM debt_repayments WHERE user_id = ${userId}
    `);
    return row?.total ?? 0;
  }

  /** 残りの借金。 */
  outstanding(userId: string): number {
    return this.summary(userId).outstanding;
  }

  summary(userId: string): DebtSummary {
    const borrowed = this.borrowed(userId);
    const repaid = this.repaid(userId);
    return { borrowed, repaid, outstanding: borrowed - repaid };
  }

  /** 返済を 1 行記録する。 */
  record(entry: DebtRepaymentEntry): DebtRepaymentRow {
    return this.db
      .insert(debtRepayments)
      .values({ ...entry, created_at: new Date().toISOString() })
      .returning()
      .get();
  }

  /** ユーザーの返済履歴を古い順に返す。 */
  listByUser(userId: string): DebtRepaymentRow[] {
    return this.db
      .select()
      .from(debtRepayments)
      .where(eq(debtRepayments.user_id, userId))
      .orderBy(asc(debtRepayments.created_at), asc(debtRepayments.id))
      .all();
  }

  /** 全体の借入・返済の合計と、残りの借金の合計(ダッシュボード用)。 */
  totals(): DebtSummary {
    const borrowed =
      this.db.get<{ total: number }>(sql`
        SELECT COALESCE(SUM(delta), 0) AS total FROM ${PLAYS} AS p WHERE outcome = 'grant'
      `)?.total ?? 0;
    const repaid =
      this.db.get<{ total: number }>(sql`SELECT COALESCE(SUM(amount), 0) AS total FROM debt_repayments`)?.total ?? 0;
    return { borrowed, repaid, outstanding: borrowed - repaid };
  }
}
