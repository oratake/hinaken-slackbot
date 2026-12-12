import { eq } from "drizzle-orm";
import type { DrizzleDB } from "../types.js";
import { chinchiroJackpot, type ChinchiroJackpotRow } from "../schema.js";

export type ChinchiroJackpotState = Omit<ChinchiroJackpotRow, "id" | "updated_at">;

const ID = 1;

const EMPTY: ChinchiroJackpotState = {
  pool: 0,
  carry_cents: 0,
  last_user_id: null,
  last_amount: null,
  last_won_at: null,
};

/** 賽の神社の賽銭箱(全体で 1 行)。 */
export class ChinchiroJackpotRepository {
  constructor(private db: DrizzleDB) {}

  /** 今の賽銭箱。まだ行がなければ空の状態を返す。 */
  get(): ChinchiroJackpotState {
    const row = this.db.select().from(chinchiroJackpot).where(eq(chinchiroJackpot.id, ID)).get();
    if (!row) return { ...EMPTY };
    const { id: _id, updated_at: _updatedAt, ...state } = row;
    return state;
  }

  save(state: ChinchiroJackpotState): void {
    const row = { id: ID, ...state, updated_at: new Date().toISOString() };
    this.db.insert(chinchiroJackpot).values(row).onConflictDoUpdate({ target: chinchiroJackpot.id, set: row }).run();
  }
}
