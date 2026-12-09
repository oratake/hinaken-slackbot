import { eq, desc, asc } from "drizzle-orm";
import type { DrizzleDB } from "../types.js";
import { userBalances, type UserBalanceRow } from "../schema.js";

/** Users without a `user_balances` row start with this balance. */
export const DEFAULT_BALANCE = 10;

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

  /** All users with a balance row, richest first (ties broken by user_id). */
  listAll(): UserBalanceRow[] {
    return this.db
      .select()
      .from(userBalances)
      .orderBy(desc(userBalances.balance), asc(userBalances.user_id))
      .all();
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