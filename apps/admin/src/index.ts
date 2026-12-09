import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";
import { getDb, ChannelRepository, MethodRepository, SettingsRepository, UserBalanceRepository } from "@slackbot/db";
import { METHOD_IDS, METHOD_LABELS } from "@slackbot/shared";
import * as v from "valibot";
import { config, validateConfig } from "./config.js";
import { registerAuthRoutes, sessionAuth } from "./auth.js";
import { fetchUserProfiles } from "./slackProfiles.js";

validateConfig(config);

const db = getDb(config.dbPath);
const channelRepo = new ChannelRepository(db);
const methodRepo = new MethodRepository(db);
const settingsRepo = new SettingsRepository(db);
const userBalanceRepo = new UserBalanceRepository(db);
methodRepo.seed();

const app = new Hono();

// Slack OIDC login + session-based auth (replaces the former basicAuth).
// sessionAuth skips /auth/* paths itself, so registering it first keeps
// /api/me (registered by registerAuthRoutes) behind the session check.
app.use("*", sessionAuth(config));
registerAuthRoutes(app, config);

// Channels
app.get("/api/channels", (c) => {
  return c.json(channelRepo.list());
});

const upsertChannelSchema = v.object({
  channel_id: v.string(),
  channel_name: v.string(),
  enabled: v.boolean(),
});

app.post("/api/channels", async (c) => {
  const body = await c.req.json();
  const parsed = v.parse(upsertChannelSchema, body);
  const row = channelRepo.upsert(parsed.channel_id, parsed.channel_name, parsed.enabled);
  return c.json(row, 201);
});

const setChannelEnabledSchema = v.object({
  enabled: v.boolean(),
});

app.put("/api/channels/:channel_id/enabled", async (c) => {
  const channelId = c.req.param("channel_id");
  const body = await c.req.json();
  const parsed = v.parse(setChannelEnabledSchema, body);
  const row = channelRepo.setEnabled(channelId, parsed.enabled);
  if (!row) return c.json({ error: "not found" }, 404);
  return c.json(row);
});

app.delete("/api/channels/:channel_id", (c) => {
  const channelId = c.req.param("channel_id");
  channelRepo.delete(channelId);
  return c.body(null, 204);
});

// Methods
app.get("/api/methods", (c) => {
  const rows = methodRepo.list();
  const byId = new Map(rows.map((r) => [r.method_id, r.enabled]));
  return c.json(
    METHOD_IDS.map((id) => ({
      method_id: id,
      label: METHOD_LABELS[id],
      enabled: byId.get(id) ?? true,
    }))
  );
});

const setMethodEnabledSchema = v.object({
  enabled: v.boolean(),
});

app.put("/api/methods/:method_id/enabled", async (c) => {
  const methodId = c.req.param("method_id") as (typeof METHOD_IDS)[number];
  if (!METHOD_IDS.includes(methodId)) {
    return c.json({ error: "unknown method" }, 400);
  }
  const body = await c.req.json();
  const parsed = v.parse(setMethodEnabledSchema, body);
  const row = methodRepo.setEnabled(methodId, parsed.enabled);
  return c.json(row);
});

// Ranking (長者番付): users with a balance row, richest first.
// Profiles come from users.list (requires users:read scope); on failure or
// when SLACK_BOT_TOKEN is unset, entries degrade to ID-only display.
app.get("/api/ranking", async (c) => {
  const rows = userBalanceRepo.listAll();
  let profiles = new Map<string, { name: string | null; avatarUrl: string | null }>();
  if (config.slackBotToken) {
    try {
      profiles = await fetchUserProfiles(config.slackBotToken);
    } catch (err) {
      console.error("[admin] users.list failed, falling back to ID-only ranking:", err);
    }
  }
  return c.json(
    rows.map((r, i) => ({
      rank: i + 1,
      user_id: r.user_id,
      name: profiles.get(r.user_id)?.name ?? null,
      avatar_url: profiles.get(r.user_id)?.avatarUrl ?? null,
      balance: r.balance,
    }))
  );
});

// Settings
app.get("/api/settings", (c) => {
  return c.json(settingsRepo.list());
});

const setSettingSchema = v.object({
  key: v.string(),
  value: v.string(),
});

app.put("/api/settings", async (c) => {
  const body = await c.req.json();
  const parsed = v.parse(setSettingSchema, body);
  const row = settingsRepo.set(parsed.key, parsed.value);
  return c.json(row);
});

// Serve static SPA in production
if (process.env.NODE_ENV === "production") {
  app.use("/*", serveStatic({ root: "./client/dist" }));
  // SPA fallback: client-side routes (/channels, /methods, /ranking, /settings) must
  // serve index.html so BrowserRouter can handle them on direct access.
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
