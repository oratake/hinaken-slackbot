import type { App } from "@slack/bolt";
import type { DrizzleDB } from "@slackbot/db";
import { handleBlackjackAction } from "../casino/games/blackjack/index.js";
import { ACTION_PREFIX } from "../casino/games/blackjack/view.js";

/** ブラックジャックの卓のボタン(Interactivity の有効化が必要)。 */
export function registerBlackjackActions(app: App, db: DrizzleDB): void {
  app.action(new RegExp(`^${ACTION_PREFIX}`), async ({ ack, body, client }) => {
    await ack();
    if (body.type !== "block_actions") return;
    const action = body.actions[0];
    if (!action || action.type !== "button" || !action.value || !body.channel) return;
    try {
      await handleBlackjackAction(
        {
          actionId: action.action_id,
          value: action.value,
          userId: body.user.id,
          channelId: body.channel.id,
          messageTs: body.message?.ts,
        },
        client as never,
        db
      );
    } catch (err) {
      console.error("Blackjack action failed:", err);
    }
  });
}
