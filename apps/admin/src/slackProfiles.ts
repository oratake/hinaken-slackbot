import { WebClient } from "@slack/web-api";

export interface UserProfile {
  /** display_name > real_name > username の優先順で解決した表示名。 */
  name: string | null;
  avatarUrl: string | null;
}

/** users.list の結果をメモリキャッシュする TTL(長者番付の再描画連打対策)。 */
const CACHE_TTL_MS = 5 * 60 * 1000;

let cache: { at: number; profiles: Map<string, UserProfile> } | null = null;

/**
 * ワークスペース内の全ユーザーのプロフィールを users.list で取得する。
 * 必要スコープ: users:read。取得失敗時は呼び出し側が ID のみ表示にフォールバックする。
 */
export async function fetchUserProfiles(botToken: string): Promise<Map<string, UserProfile>> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.profiles;

  const client = new WebClient(botToken);
  const profiles = new Map<string, UserProfile>();
  let cursor: string | undefined;
  do {
    const res = await client.users.list({ limit: 200, cursor });
    for (const u of res.members ?? []) {
      // 削除済みユーザーとボットは表示対象外
      if (!u.id || u.deleted || u.is_bot) continue;
      profiles.set(u.id, {
        name: u.profile?.display_name || u.profile?.real_name || u.name || null,
        avatarUrl: u.profile?.image_72 ?? null,
      });
    }
    cursor = res.response_metadata?.next_cursor || undefined;
  } while (cursor);

  cache = { at: Date.now(), profiles };
  return profiles;
}

/** テスト用のキャッシュクリア。 */
export function clearProfileCache(): void {
  cache = null;
}