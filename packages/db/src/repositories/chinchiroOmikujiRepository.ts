import { and, eq } from "drizzle-orm";
import type { DrizzleDB } from "../types.js";
import { chinchiroOmikuji, type ChinchiroOmikujiRow } from "../schema.js";

/** 保存する内容。blessing_left は省くと 0。 */
export type ChinchiroOmikujiEntry = Omit<typeof chinchiroOmikuji.$inferInsert, "updated_at">;

export class ChinchiroOmikujiRepository {
  constructor(private db: DrizzleDB) {}

  /** 指定日(日本時間 YYYY-MM-DD)のくじ。まだ引いていなければ undefined。 */
  get(userId: string, date: string): ChinchiroOmikujiRow | undefined {
    return this.db
      .select()
      .from(chinchiroOmikuji)
      .where(and(eq(chinchiroOmikuji.user_id, userId), eq(chinchiroOmikuji.date, date)))
      .get();
  }

  /** その日の行を作るか、上書きする。 */
  save(entry: ChinchiroOmikujiEntry): ChinchiroOmikujiRow {
    const row = { ...entry, updated_at: new Date().toISOString() };
    return this.db
      .insert(chinchiroOmikuji)
      .values(row)
      .onConflictDoUpdate({ target: [chinchiroOmikuji.user_id, chinchiroOmikuji.date], set: row })
      .returning()
      .get();
  }
}
