import { eq, desc } from "drizzle-orm";
import type { DrizzleDB } from "../types.js";
import { chinchiroHistory, type ChinchiroHistoryRow } from "../schema.js";

export interface ChinchiroHistoryEntry {
  user_id: string;
  channel_id: string;
  bet: number;
  /** 親(Bot)の各投の出目。 */
  dealer_rolls: number[][];
  dealer_hand: string;
  /** 子(ユーザー)の各投の出目。親の役で決着した場合は空。 */
  player_rolls: number[][];
  player_hand: string;
  /** "win" / "lose" / "draw" for games, "grant" for the relief loan when balance hits $0. */
  outcome: "win" | "lose" | "draw" | "grant";
  delta: number;
  balance_after: number;
  /** その回に効いていた「今日の賽」の id(くじを引いていない日と貸付は null)。 */
  omikuji?: string | null;
  /** 賽銭箱のジャックポットで受け取った額(delta に含む)。 */
  jackpot?: number | null;
}

export class ChinchiroHistoryRepository {
  constructor(private db: DrizzleDB) {}

  record(entry: ChinchiroHistoryEntry): ChinchiroHistoryRow {
    return this.db
      .insert(chinchiroHistory)
      .values({
        ...entry,
        dealer_rolls: JSON.stringify(entry.dealer_rolls),
        player_rolls: JSON.stringify(entry.player_rolls),
        created_at: new Date().toISOString(),
      })
      .returning()
      .get();
  }

  listByUser(userId: string, limit = 50): ChinchiroHistoryRow[] {
    return this.db
      .select()
      .from(chinchiroHistory)
      .where(eq(chinchiroHistory.user_id, userId))
      .orderBy(desc(chinchiroHistory.id))
      .limit(limit)
      .all();
  }
}
