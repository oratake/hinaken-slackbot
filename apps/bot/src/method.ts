import type { MethodId } from "@slackbot/shared";
import type { WebClient } from "@slack/web-api";
import type { DrizzleDB } from "@slackbot/db";

export interface MethodContext {
  event: {
    type: string;
    text?: string;
    channel?: string;
    channel_type?: string;
    user?: string;
    bot_id?: string;
    subtype?: string;
    event_id?: string;
    ts?: string;
  };
  client: WebClient;
  db: DrizzleDB;
}

export interface MethodResult {
  text: string;
  /** Override the bot's display name for this reply (chat.postMessage `username`). */
  username?: string;
  /** Override the bot's icon for this reply (chat.postMessage `icon_url`). */
  iconUrl?: string;
  /** Override the bot's icon with an emoji (chat.postMessage `icon_emoji`, e.g. ":456sai:"). */
  iconEmoji?: string;
}

/**
 * ボットの機能 1 つ。名前・カテゴリ・使い方は `@slackbot/shared` の `COMMAND_CATALOG` に、同じ `id` で定義する。
 */
export interface BotMethod {
  id: MethodId;
  match(text: string): boolean;
  execute(text: string, ctx: MethodContext): Promise<MethodResult | void>;
}
