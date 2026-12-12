import type { App } from "@slack/bolt";
import { SettingsRepository, type DrizzleDB } from "@slackbot/db";
import { config } from "../config.js";

const NOTIFY_CHANNEL_KEY = "notify_channel_id";

/**
 * Resolve the notification channel ID.
 * Priority: DB (app_settings) > env (NOTIFY_CHANNEL_ID) > undefined.
 * The env value is a fallback only — it is NOT written to the DB.
 */
function getNotifyChannelId(settingsRepo: SettingsRepository): string | undefined {
  return settingsRepo.get(NOTIFY_CHANNEL_KEY)?.value ?? config.notifyChannelIdEnv;
}

/** ワークスペースの出来事(チャンネル作成・絵文字追加)を通知チャンネルに知らせる。 */
export function registerNotifications(app: App, db: DrizzleDB): void {
  const settingsRepo = new SettingsRepository(db);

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
}
