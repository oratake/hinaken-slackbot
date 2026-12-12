import { Hono } from "hono";
import {
  addPendingStakes,
  BlackjackGameRepository,
  DEFAULT_BALANCE,
  DebtRepository,
  PlayStatsRepository,
  UserBalanceRepository,
  DAY_MS,
  fillDaily,
  jstDate,
  jstStartOfDay,
  summarizeUser,
  type DrizzleDB,
  type Play,
} from "@slackbot/db";
import { resolveProfiles, type UserProfile } from "../slackProfiles.js";

/** ダッシュボードの推移グラフと大勝負の期間(日)。 */
const DASHBOARD_DAYS = 30;
/** Slack のユーザー ID(U / W + 英数字)と、デモユーザーの ID。 */
const USER_ID_RE = /^[UW][A-Z0-9]{2,}$/;
/** 個人ページの対戦履歴に出す件数。 */
const USER_HISTORY_LIMIT = 50;

// Profiles come from users.list (requires users:read scope); on failure or
// when SLACK_BOT_TOKEN is unset, entries degrade to ID-only display.
type Profiles = Map<string, UserProfile>;

function userRef(profiles: Profiles, userId: string) {
  const profile = profiles.get(userId);
  return { user_id: userId, name: profile?.name ?? null, avatar_url: profile?.avatarUrl ?? null };
}

/** 画面に出す勝負の形(ユーザー名とアイコンを足す)。 */
function playView(profiles: Profiles, p: Play) {
  return { ...p, ...userRef(profiles, p.user_id) };
}

/** カジノの閲覧: ダッシュボード・長者番付・個人ページ。 */
export function casinoRoutes(db: DrizzleDB, slackBotToken: string): Hono {
  const userBalanceRepo = new UserBalanceRepository(db);
  const playStatsRepo = new PlayStatsRepository(db);
  const debtRepo = new DebtRepository(db);
  const blackjackRepo = new BlackjackGameRepository(db);
  const app = new Hono();

  // 長者番付: 軍資金の行を持つ人を、多い順に
  function rankingEntries(profiles: Profiles) {
    return userBalanceRepo
      .listAll()
      .map((r, i) => ({ rank: i + 1, ...userRef(profiles, r.user_id), balance: r.balance, pending: r.pending }));
  }

  app.get("/ranking", async (c) => {
    const profiles = await resolveProfiles(slackBotToken);
    return c.json(rankingEntries(profiles));
  });

  // Dashboard: KPI・日別のプレイ数・番付上位・大勝負・最近のプレイ
  app.get("/dashboard", async (c) => {
    const now = new Date();
    // 期間の始まりは、日本時間で (DASHBOARD_DAYS - 1) 日前の 0 時
    const since = jstStartOfDay(jstDate(new Date(now.getTime() - (DASHBOARD_DAYS - 1) * DAY_MS)));
    const profiles = await resolveProfiles(slackBotToken);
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

  // User page: ログインしていれば誰のページでも見られる(長者番付と同じ公開範囲)
  app.get("/users/:user_id", async (c) => {
    const userId = c.req.param("user_id");
    if (!USER_ID_RE.test(userId)) return c.json({ error: "invalid user id" }, 400);

    const profiles = await resolveProfiles(slackBotToken);
    const { rank, total, balance, pending } = userBalanceRepo.standing(userId);
    // BJ の卓が開いていた間の残高は、保留中の賭け金の分だけ少なく記録されているので足し戻す(#22)
    const stakeWindows = blackjackRepo.stakeWindows(userId);
    const plays = addPendingStakes(playStatsRepo.listByUser(userId), stakeWindows, (p) => p.game === "blackjack");
    const repayments = addPendingStakes(debtRepo.listByUser(userId), stakeWindows);
    return c.json({
      profile: {
        ...userRef(profiles, userId),
        // 軍資金の行がなければ、まだ遊んでいないので順位はなく、軍資金は初期値
        rank,
        totalUsers: total,
        balance,
        pending,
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

  return app;
}
