import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";
import {
  getDb,
  addPendingStakes,
  BlackjackGameRepository,
  ChannelRepository,
  DEFAULT_BALANCE,
  DebtRepository,
  MethodRepository,
  PlayStatsRepository,
  SettingsRepository,
  UserBalanceRepository,
  DAY_MS,
  fillDaily,
  jstDate,
  jstStartOfDay,
  summarizeUser,
  type Play,
} from "@slackbot/db";
import { COMMAND_CATALOG, METHOD_IDS } from "@slackbot/shared";
import * as v from "valibot";
import { config, validateConfig } from "./config.js";
import { registerAuthRoutes, sessionAuth } from "./auth.js";
import { resolveProfiles, type UserProfile } from "./slackProfiles.js";

validateConfig(config);

const db = getDb(config.dbPath);
const channelRepo = new ChannelRepository(db);
const methodRepo = new MethodRepository(db);
const settingsRepo = new SettingsRepository(db);
const userBalanceRepo = new UserBalanceRepository(db);
const playStatsRepo = new PlayStatsRepository(db);
const debtRepo = new DebtRepository(db);
const blackjackRepo = new BlackjackGameRepository(db);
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
    COMMAND_CATALOG.map((c) => ({
      method_id: c.id,
      category: c.category,
      label: c.label,
      enabled: byId.get(c.id) ?? true,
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
type Profiles = Map<string, UserProfile>;

function userRef(profiles: Profiles, userId: string) {
  const profile = profiles.get(userId);
  return { user_id: userId, name: profile?.name ?? null, avatar_url: profile?.avatarUrl ?? null };
}

function rankingEntries(profiles: Profiles) {
  return userBalanceRepo
    .listAll()
    .map((r, i) => ({ rank: i + 1, ...userRef(profiles, r.user_id), balance: r.balance, pending: r.pending }));
}

/** 画面に出す勝負の形(ユーザー名とアイコンを足す)。 */
function playView(profiles: Profiles, p: Play) {
  return { ...p, ...userRef(profiles, p.user_id) };
}

app.get("/api/ranking", async (c) => {
  const profiles = await resolveProfiles(config.slackBotToken);
  return c.json(rankingEntries(profiles));
});

/** ダッシュボードの推移グラフと大勝負の期間(日)。 */
const DASHBOARD_DAYS = 30;

// Dashboard: KPI・日別のプレイ数・番付上位・大勝負・最近のプレイ
app.get("/api/dashboard", async (c) => {
  const now = new Date();
  // 期間の始まりは、日本時間で (DASHBOARD_DAYS - 1) 日前の 0 時
  const since = jstStartOfDay(jstDate(new Date(now.getTime() - (DASHBOARD_DAYS - 1) * DAY_MS)));
  const profiles = await resolveProfiles(config.slackBotToken);
  const debt = debtRepo.summary();
  return c.json({
    kpi: {
      ...playStatsRepo.kpi(new Date(now.getTime() - 7 * DAY_MS)),
      outstandingDebt: debt.outstanding,
      repaidTotal: debt.repaid,
    },
    daily: fillDaily(playStatsRepo.dailyCounts(since), DASHBOARD_DAYS, now),
    topRanking: rankingEntries(profiles).slice(0, 5),
    bigGames: playStatsRepo.bigGames(since, 5).map((p) => playView(profiles, p)),
    recentPlays: playStatsRepo.recent(10).map((p) => playView(profiles, p)),
  });
});

/** Slack のユーザー ID(U / W + 英数字)と、デモユーザーの ID。 */
const USER_ID_RE = /^[UW][A-Z0-9]{2,}$/;
/** 個人ページの対戦履歴に出す件数。 */
const USER_HISTORY_LIMIT = 50;

// User page: ログインしていれば誰のページでも見られる(長者番付と同じ公開範囲)
app.get("/api/users/:user_id", async (c) => {
  const userId = c.req.param("user_id");
  if (!USER_ID_RE.test(userId)) return c.json({ error: "invalid user id" }, 400);

  const profiles = await resolveProfiles(config.slackBotToken);
  const ranking = userBalanceRepo.listAll();
  const rankIndex = ranking.findIndex((r) => r.user_id === userId);
  // BJ の卓が開いていた間の残高は、保留中の賭け金の分だけ少なく記録されているので足し戻す(#22)
  const stakeWindows = blackjackRepo.stakeWindows(userId);
  const plays = addPendingStakes(playStatsRepo.listByUser(userId), stakeWindows, (p) => p.game === "blackjack");
  const repayments = addPendingStakes(debtRepo.listByUser(userId), stakeWindows);
  return c.json({
    profile: {
      ...userRef(profiles, userId),
      // 軍資金の行がなければ、まだ遊んでいないので順位はなく、軍資金は初期値
      rank: rankIndex >= 0 ? rankIndex + 1 : null,
      totalUsers: ranking.length,
      balance: ranking[rankIndex]?.balance ?? DEFAULT_BALANCE,
      pending: ranking[rankIndex]?.pending ?? 0,
      initialBalance: DEFAULT_BALANCE,
    },
    summary: summarizeUser(plays, repayments),
    debt: debtRepo.summary(userId),
    // 新しい順
    repayments: repayments
      .map((r) => ({ id: r.id, amount: r.amount, debt_after: r.debt_after, created_at: r.created_at }))
      .reverse(),
    history: plays
      .slice(-USER_HISTORY_LIMIT)
      .reverse()
      .map((p) => playView(profiles, p)),
  });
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
  // SPA fallback: client-side routes (/dashboard, /channels, /methods, /ranking, /users/:id, /settings) must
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
