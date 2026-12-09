import path from "node:path";
import dotenv from "dotenv";

// .env lives at the monorepo root, three levels above apps/admin/src/
dotenv.config({ path: path.resolve(import.meta.dirname, "../../../.env") });

export interface Config {
  dbPath: string;
  port: number;
  // Slack OpenID Connect ("Sign in with Slack") — admin UI authentication
  slackClientId: string;
  slackClientSecret: string;
  slackWorkspaceId: string; // only members of this workspace (T...) may log in
  slackRedirectUri: string; // optional; derived from the request when empty
  sessionSecret: string; // signs the admin session cookie
  slackBotToken: string; // xoxb-...; users:read for the ranking page (optional, degrades to ID-only)
}

export const config: Config = {
  dbPath: process.env.DB_PATH ?? "./slackbot.sqlite",
  port: parseInt(process.env.PORT ?? "3000", 10),
  slackClientId: process.env.SLACK_CLIENT_ID ?? "",
  slackClientSecret: process.env.SLACK_CLIENT_SECRET ?? "",
  slackWorkspaceId: process.env.SLACK_WORKSPACE_ID ?? "",
  slackRedirectUri: process.env.SLACK_REDIRECT_URI ?? "",
  sessionSecret: process.env.ADMIN_SESSION_SECRET ?? "",
  slackBotToken: process.env.SLACK_BOT_TOKEN ?? "",
};

/** Fail fast when required Slack OIDC settings are missing. */
export function validateConfig(config: Config): void {
  const missing: string[] = [];
  if (!config.slackClientId) missing.push("SLACK_CLIENT_ID");
  if (!config.slackClientSecret) missing.push("SLACK_CLIENT_SECRET");
  if (!config.slackWorkspaceId) missing.push("SLACK_WORKSPACE_ID");
  if (!config.sessionSecret) missing.push("ADMIN_SESSION_SECRET");
  if (missing.length > 0) {
    console.error(
      `[admin] 必須の環境変数が未設定です: ${missing.join(", ")}\n` +
        `  .env.example を参照してください。ADMIN_SESSION_SECRET は \`openssl rand -hex 32\` で生成できます。`
    );
    process.exit(1);
  }
}