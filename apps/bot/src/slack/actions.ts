import type { App } from "@slack/bolt";
import { ChannelRepository, MethodRepository, chinchiroHistory, type DrizzleDB } from "@slackbot/db";
import { eq } from "drizzle-orm";
import { REPLAY, wager } from "../casino/games/chinchiro.js";
import { handleBlackjackAction } from "../casino/games/blackjack/index.js";
import { ACTION_PREFIX } from "../casino/games/blackjack/view.js";

export function registerGameActions(app: App, db: DrizzleDB): void {
  app.action(REPLAY, async ({ ack, body, client }) => {
    await ack();
    if (body.type !== "block_actions" || !body.channel) return;
    const action = body.actions[0];
    if (action?.type !== "button" || !action.value) return;
    const channel = body.channel.id;
    const user = body.user.id;
    const source = Number(action.value);
    if (!Number.isSafeInteger(source)) return;
    const game = db.select().from(chinchiroHistory).where(eq(chinchiroHistory.id, source)).get();
    if (!game || !new ChannelRepository(db).get(channel)?.enabled ||
        !new MethodRepository(db).get("chinchiro")?.enabled) return;
    const ctx = { db, client: client as never, event: { type: "block_actions", channel, user } };
    const reply = await wager(ctx, user, channel, game.bet, source);
    if (reply) await client.chat.postEphemeral({ channel, user, text: reply.text });
  });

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
