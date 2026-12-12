import { chinchiroHistory, type DrizzleDB } from "@slackbot/db";
import type { MethodContext } from "../method.js";

/** テスト用: 返信を post しないメソッド向けの、最小限の MethodContext。 */
export function makeMethodCtx(db: DrizzleDB, user = "U1"): MethodContext {
  return {
    event: { type: "message", text: "", user, channel: "C1" },
    client: {},
    db,
  } as unknown as MethodContext;
}

/** テスト用: チンチロの貸付を n 回分入れて、借金を $n 増やす。 */
export function borrow(db: DrizzleDB, userId: string, n = 1): void {
  for (let i = 0; i < n; i++) {
    db.insert(chinchiroHistory)
      .values({
        user_id: userId,
        channel_id: "C1",
        bet: 0,
        dealer_rolls: "[]",
        dealer_hand: "",
        player_rolls: "[]",
        player_hand: "",
        outcome: "grant",
        delta: 1,
        balance_after: 1,
        created_at: "2026-12-01T00:00:00.000Z",
      })
      .run();
  }
}
