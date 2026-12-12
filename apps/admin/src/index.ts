import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";
import { getDb, MethodRepository } from "@slackbot/db";
import { config, validateConfig } from "./config.js";
import { registerAuthRoutes, sessionAuth } from "./auth.js";
import { casinoRoutes } from "./routes/casino.js";
import { slackRoutes } from "./routes/slack.js";

validateConfig(config);

const db = getDb(config.dbPath);
new MethodRepository(db).seed();

const app = new Hono();

// Slack OIDC login + session-based auth (replaces the former basicAuth).
// sessionAuth skips /auth/* paths itself, so registering it first keeps
// /api/me (registered by registerAuthRoutes) behind the session check.
app.use("*", sessionAuth(config));
registerAuthRoutes(app, config);

// パスは分割前と同じ /api/... のまま(クライアントとの互換)
app.route("/api", slackRoutes(db)); // ボット設定: channels / methods / settings
app.route("/api", casinoRoutes(db, config.slackBotToken)); // カジノ: dashboard / ranking / users

// Serve static SPA in production
if (process.env.NODE_ENV === "production") {
  app.use("/*", serveStatic({ root: "./client/dist" }));
  // SPA fallback: client-side routes must serve index.html so BrowserRouter can handle them on direct access.
  //   カジノ: /dashboard, /ranking, /users/:id
  //   ボット設定: /channels, /methods(機能), /settings(通知)
  const indexHtml = readFileSync("./client/dist/index.html", "utf-8");
  app.get("*", (c) => {
    if (c.req.path.startsWith("/api/")) {
      return c.json({ error: "not found" }, 404);
    }
    return c.html(indexHtml);
  });
}

const port = config.port;
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`Admin server listening on http://127.0.0.1:${info.port}`);
});
