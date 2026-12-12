import type { CommandCategory } from "@slackbot/shared";

export interface Channel {
  channel_id: string;
  channel_name: string;
  enabled: boolean;
}

export interface Method {
  method_id: string;
  category: CommandCategory;
  label: string;
  enabled: boolean;
}

export interface Setting {
  key: string;
  value: string;
}

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (res.status === 401) {
    // Session expired or missing → bounce through the Slack login flow.
    window.location.href = "/auth/slack/login";
    throw new Error("Unauthorized");
  }
  if (!res.ok) {
    throw new Error(`API error ${res.status}: ${await res.text()}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export interface RankingEntry {
  rank: number;
  user_id: string;
  name: string | null;
  avatar_url: string | null;
  /** 手元の残高と、ブラックジャックの卓に保留中の賭け金の合計 */
  balance: number;
  /** うち、ブラックジャックの卓に保留中の賭け金 */
  pending: number;
}

export type GameId = "chohan" | "chinchiro" | "blackjack";

/** 勝負 1 回分(丁半・チンチロ・ブラックジャック共通の形。サーバーの Play にユーザー名とアイコンを足したもの) */
export interface Play {
  game: GameId;
  id: number;
  user_id: string;
  name: string | null;
  avatar_url: string | null;
  channel_id: string;
  bet: number;
  outcome: "win" | "lose" | "draw" | "grant";
  /** ユーザーから見た軍資金の増減 */
  delta: number;
  balance_after: number;
  created_at: string;
  pick: "cho" | "han" | null;
  die1: number | null;
  die2: number | null;
  sum: number | null;
  dealer_hand: string | null;
  /** 親の役で決着した回は "" */
  player_hand: string | null;
  /** ブラックジャックのみ。各ハンドとディーラーの札(JSON 文字列) */
  player_cards: string | null;
  dealer_cards: string | null;
}

export interface Dashboard {
  kpi: {
    totalPlays: number;
    activeUsers: number;
    totalBalance: number;
    totalUsers: number;
    grantCount: number;
    /** 帝愛ファイナンスの貸付残高(全員の残りの借金の合計) */
    outstandingDebt: number;
    /** これまでに返済された額の合計 */
    repaidTotal: number;
  };
  daily: { date: string; chohan: number; chinchiro: number; blackjack: number }[];
  topRanking: RankingEntry[];
  bigGames: Play[];
  recentPlays: Play[];
}

export interface GameStats {
  plays: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number | null;
  net: number;
  biggestWin: number;
  biggestLoss: number;
  grants: number;
}

export interface UserPageData {
  profile: {
    user_id: string;
    name: string | null;
    avatar_url: string | null;
    rank: number | null;
    totalUsers: number;
    /** 手元の残高と、ブラックジャックの卓に保留中の賭け金の合計 */
    balance: number;
    /** うち、ブラックジャックの卓に保留中の賭け金 */
    pending: number;
    /** 初めて遊ぶときの軍資金 */
    initialBalance: number;
  };
  summary: {
    stats: Record<GameId | "total", GameStats>;
    balanceHistory: { at: string; balance: number }[];
    style: {
      avgBet: number | null;
      avgBetRatio: number | null;
      allIn: { plays: number; wins: number };
      longestWinStreak: number;
      longestLoseStreak: number;
      peak: { at: string; balance: number } | null;
      /** 日本時間の 0〜23 時ごとの勝負の数 */
      hourly: number[];
    };
    chohanPicks: { cho: { plays: number; wins: number }; han: { plays: number; wins: number } };
  };
  /** 帝愛ファイナンスとの取引 */
  debt: { borrowed: number; repaid: number; outstanding: number };
  /** 返済履歴(新しい順) */
  repayments: { id: number; amount: number; debt_after: number; created_at: string }[];
  /** 新しい順 */
  history: Play[];
}

export interface Me {
  sub: string;
  email?: string;
  name?: string;
  picture?: string;
}

export const api = {
  getMe: () => fetchJson<{ user: Me | null }>("/api/me"),
  getChannels: () => fetchJson<Channel[]>("/api/channels"),
  upsertChannel: (data: { channel_id: string; channel_name: string; enabled: boolean }) =>
    fetchJson<Channel>("/api/channels", { method: "POST", body: JSON.stringify(data) }),
  setChannelEnabled: (channelId: string, enabled: boolean) =>
    fetchJson<Channel>(`/api/channels/${channelId}/enabled`, {
      method: "PUT",
      body: JSON.stringify({ enabled }),
    }),
  deleteChannel: (channelId: string) =>
    fetchJson<void>(`/api/channels/${channelId}`, { method: "DELETE" }),

  getMethods: () => fetchJson<Method[]>("/api/methods"),
  setMethodEnabled: (methodId: string, enabled: boolean) =>
    fetchJson<{ method_id: string; enabled: boolean }>(`/api/methods/${methodId}/enabled`, {
      method: "PUT",
      body: JSON.stringify({ enabled }),
    }),

  getRanking: () => fetchJson<RankingEntry[]>("/api/ranking"),
  getDashboard: () => fetchJson<Dashboard>("/api/dashboard"),
  getUser: (userId: string) => fetchJson<UserPageData>(`/api/users/${encodeURIComponent(userId)}`),

  getSettings: () => fetchJson<Setting[]>("/api/settings"),
  setSetting: (key: string, value: string) =>
    fetchJson<Setting>("/api/settings", { method: "PUT", body: JSON.stringify({ key, value }) }),
};
