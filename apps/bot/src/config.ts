import path from "node:path";
import dotenv from "dotenv";

// .env lives at the monorepo root, three levels above apps/bot/src/
dotenv.config({ path: path.resolve(import.meta.dirname, "../../../.env") });

export const config = {
  slackBotToken: process.env.SLACK_BOT_TOKEN,
  slackAppToken: process.env.SLACK_APP_TOKEN,
  dbPath: process.env.DB_PATH ?? "./slackbot.sqlite",
  /** Fallback notify channel (used only when DB has no value). Not written to DB. */
  notifyChannelIdEnv: process.env.NOTIFY_CHANNEL_ID,
  /** 占いの文章を Claude に書かせる API キー。未設定なら部品の組み合わせだけで返す。 */
  anthropicApiKey: process.env.ANTHROPIC_API_KEY,
  /** 占いの文章を書くモデル(既定: claude-opus-5-5)。 */
  fortuneModel: process.env.FORTUNE_MODEL,
};
