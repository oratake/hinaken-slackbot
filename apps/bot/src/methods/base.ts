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

/** One line of the 「コマンド一覧」 output. */
export interface MethodUsage {
  /** Example of what to type in Slack (e.g. "2D6"). */
  command: string;
  /** Very short explanation shown next to the command. */
  description: string;
}

export interface BotMethod {
  id: string;
  label: string;
  /** Shown by 「コマンド一覧」. Omit to keep the method out of the list. */
  usage?: MethodUsage[];
  match(text: string): boolean;
  execute(text: string, ctx: MethodContext): Promise<MethodResult | void>;
}
