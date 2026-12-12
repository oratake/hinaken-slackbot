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

/** 賭場(軍資金を使うもの)か、それ以外の道具か。コマンド一覧や管理画面での分類に使う。 */
export type MethodCategory = "casino" | "tool";

export interface BotMethod {
  id: string;
  category: MethodCategory;
  label: string;
  /** Shown by 「コマンド一覧」. Omit to keep the method out of the list. */
  usage?: MethodUsage[];
  match(text: string): boolean;
  execute(text: string, ctx: MethodContext): Promise<MethodResult | void>;
}
