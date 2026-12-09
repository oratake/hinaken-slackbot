import { eq, desc } from "drizzle-orm";
import type { DrizzleDB } from "../types.js";
import { betHistory, type BetHistoryRow } from "../schema.js";

export interface BetHistoryEntry {
  user_id: string;
  channel_id: string;
  bet: number;
  pick: "cho" | "han";
  die1: number;
  die2: number;
  sum: number;
  /** "win" / "lose" for bets, "grant" for the relief loan when balance hits $0. */
  outcome: "win" | "lose" | "grant";
  balance_after: number;
}

export class BetHistoryRepository {
  constructor(private db: DrizzleDB) {}

  record(entry: BetHistoryEntry): BetHistoryRow {
    return this.db
      .insert(betHistory)
      .values({ ...entry, created_at: new Date().toISOString() })
      .returning()
      .get();
  }

  listByUser(userId: string, limit = 50): BetHistoryRow[] {
    return this.db
      .select()
      .from(betHistory)
      .where(eq(betHistory.user_id, userId))
      .orderBy(desc(betHistory.id))
      .limit(limit)
      .all();
  }
}