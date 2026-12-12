import { App } from "@slack/bolt";
import { getDb, MethodRepository, SettingsRepository } from "@slackbot/db";
import { config } from "./config.js";
import { methods } from "./methods/index.js";
import { handleBlackjackAction } from "./methods/blackjack/index.js";
import { ACTION_PREFIX } from "./methods/blackjack/view.js";
import { createDispatcher } from "./dispatcher.js";

const NOTIFY_CHANNEL_KEY = "notify_channel_id";

/**
 * Resolve the notification channel ID.
 * Priority: DB (app_settings) > env (NOTIFY_CHANNEL_ID) > undefined.
 * The env value is a fallback only — it is NOT written to the DB.
 */
function getNotifyChannelId(settingsRepo: SettingsRepository): string | undefined {
  return settingsRepo.get(NOTIFY_CHANNEL_KEY)?.value ?? config.notifyChannelIdEnv;
}

async function main() {
  if (!config.slackBotToken || !config.slackAppToken) {
    console.error("Missing SLACK_BOT_TOKEN or SLACK_APP_TOKEN");
    process.exit(1);
  }

  const db = getDb(config.dbPath);
  const methodRepo = new MethodRepository(db);
  const settingsRepo = new SettingsRepository(db);
  methodRepo.seed();

  const app = new App({
    token: config.slackBotToken,
    appToken: config.slackAppToken,
    socketMode: true,
  });

  const dispatch = createDispatcher({ db, methods, client: app.client as never });

  app.event("message", async ({ event }) => {
    await dispatch(event as never);
  });

  // ブラックジャックの卓のボタン(Interactivity の有効化が必要)。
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

  app.event("channel_created", async ({ event, client }) => {
    const channelId = getNotifyChannelId(settingsRepo);
    if (!channelId) {
      console.warn("notify_channel_id not set (DB or env); skipping channel_created notification");
      return;
    }
    const name = (event as { name?: string }).name;
    const creator = (event as { creator?: string }).creator;
    if (!name || !creator) return;
    await client.chat.postMessage({
      channel: channelId,
      text: `<@${creator}> makes channel "#${name}"`,
    });
  });

  app.event("emoji_changed", async ({ event, client }) => {
    const ev = event as { subtype?: string; name?: string };
    if (ev.subtype !== "add" || !ev.name) return;
    const channelId = getNotifyChannelId(settingsRepo);
    if (!channelId) {
      console.warn("notify_channel_id not set (DB or env); skipping emoji_changed notification");
      return;
    }
    await client.chat.postMessage({
      channel: channelId,
      text: `:tada: 新スタンプ :${ev.name}: が追加されました`,
    });
  });

  await app.start();
  console.log("Slack bot started in Socket Mode");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
