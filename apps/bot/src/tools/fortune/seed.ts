/**
 * 占いの「1 日固定」を支える決定的な乱数と、日付まわりのユーティリティ。
 *
 * 同じ種(ユーザー ID + 日付 + 占いの種類)からは常に同じ乱数列が出るので、
 * その日のうちは何度占っても同じ結果になる。
 */

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const WEEKDAYS_JA = ["日", "月", "火", "水", "木", "金", "土"];

/** JST の日付を YYYY-MM-DD で返す(サーバーのタイムゾーンに左右されない)。 */
export function jstDate(now: Date = new Date()): string {
  return new Date(now.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);
}

/** YYYY-MM-DD を [年, 月, 日] に分解する。 */
export function splitDate(date: string): [number, number, number] {
  const [y, m, d] = date.split("-").map((v) => parseInt(v, 10));
  return [y, m, d];
}

/** YYYY-MM-DD に日数を足す。 */
export function addDays(date: string, days: number): string {
  const [y, m, d] = splitDate(date);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** YYYY-MM-DD の曜日(日〜土)。 */
export function weekdayJa(date: string): string {
  const [y, m, d] = splitDate(date);
  return WEEKDAYS_JA[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** 月から季節を返す(3〜5 月: 春、6〜8 月: 夏、9〜11 月: 秋、12〜2 月: 冬)。 */
export function seasonJa(month: number): string {
  if (month >= 3 && month <= 5) return "春";
  if (month >= 6 && month <= 8) return "夏";
  if (month >= 9 && month <= 11) return "秋";
  return "冬";
}

/** 文字列から 32bit のハッシュ値を作る(FNV-1a)。 */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (const ch of s) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** 種文字列から決定的な乱数関数 (0 以上 1 未満) を作る(mulberry32)。 */
export function createRng(seed: string): () => number {
  let a = hashString(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

/** 1〜max の整数。 */
export function rollInt(rng: () => number, max: number): number {
  return Math.floor(rng() * max) + 1;
}

export function weightedPick<T>(rng: () => number, items: readonly { value: T; weight: number }[]): T {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let r = rng() * total;
  for (const item of items) {
    r -= item.weight;
    if (r < 0) return item.value;
  }
  return items[items.length - 1].value;
}
