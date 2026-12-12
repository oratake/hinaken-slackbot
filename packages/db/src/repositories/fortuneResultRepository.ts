import { and, eq } from "drizzle-orm";
import type { DrizzleDB } from "../types.js";
import { fortuneResults, type FortuneResultRow } from "../schema.js";

export interface FortuneResultEntry {
  user_id: string;
  /** JST の日付 (YYYY-MM-DD)。 */
  date: string;
  kind: string;
  /** 計算で決めた結果。JSON 文字列にして保存する。 */
  facts: Record<string, unknown>;
  text: string;
  source: "ai" | "template";
}

export class FortuneResultRepository {
  constructor(private db: DrizzleDB) {}

  get(userId: string, date: string, kind: string): FortuneResultRow | undefined {
    return this.db
      .select()
      .from(fortuneResults)
      .where(
        and(eq(fortuneResults.user_id, userId), eq(fortuneResults.date, date), eq(fortuneResults.kind, kind))
      )
      .get();
  }

  /** その日にユーザーが占った結果すべて。 */
  listByUserAndDate(userId: string, date: string): FortuneResultRow[] {
    return this.db
      .select()
      .from(fortuneResults)
      .where(and(eq(fortuneResults.user_id, userId), eq(fortuneResults.date, date)))
      .all();
  }

  /**
   * 結果を保存する。同じユーザー・日付・種類の結果がすでにあれば上書きせず、
   * 保存済みの方を返す(同時に占われたときも 1 日 1 件に揃えるため)。
   */
  saveOrGet(entry: FortuneResultEntry): FortuneResultRow {
    this.db
      .insert(fortuneResults)
      .values({ ...entry, facts: JSON.stringify(entry.facts), created_at: new Date().toISOString() })
      .onConflictDoNothing()
      .run();
    return this.get(entry.user_id, entry.date, entry.kind)!;
  }
}
