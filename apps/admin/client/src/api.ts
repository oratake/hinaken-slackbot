export interface Channel {
  channel_id: string;
  channel_name: string;
  enabled: boolean;
}

export interface Method {
  method_id: string;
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
  balance: number;
}

export interface Me {
  sub: string;
  email?: string;
  name?: string;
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

  getSettings: () => fetchJson<Setting[]>("/api/settings"),
  setSetting: (key: string, value: string) =>
    fetchJson<Setting>("/api/settings", { method: "PUT", body: JSON.stringify({ key, value }) }),
};
