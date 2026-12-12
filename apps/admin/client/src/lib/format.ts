import type { GameId, Play } from "../api.js";

export const GAME_LABELS: Record<GameId, string> = {
  chohan: "丁半",
  chinchiro: "チンチロ",
  blackjack: "ブラックジャック",
};

/** チンチロの役の表示名 */
const HAND_LABELS: Record<string, string> = {
  pinzoro: "ピンゾロ",
  zorome: "ゾロ目",
  shigoro: "シゴロ",
  me: "目",
  menashi: "目なし",
  hifumi: "ヒフミ",
};

export function handLabel(kind: string | null): string {
  return (kind && HAND_LABELS[kind]) || "—";
}

export function formatBalance(n: number): string {
  return `$${n.toLocaleString("en-US")}`;
}

/** 増減を +$3 / −$2 / ±$0 の形にする */
export function formatDelta(n: number): string {
  if (n > 0) return `+${formatBalance(n)}`;
  if (n < 0) return `−${formatBalance(-n)}`;
  return "±$0";
}

export function formatPercent(rate: number | null): string {
  return rate === null ? "—" : `${Math.round(rate * 100)}%`;
}

const DATE_TIME = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const DATE_ONLY = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric" });

/** 日本時間の「12/10 21:05」 */
export function formatDateTime(iso: string): string {
  return DATE_TIME.format(new Date(iso));
}

/** 日本時間の「12/10」 */
export function formatDate(iso: string): string {
  return DATE_ONLY.format(new Date(iso));
}

/** YYYY-MM-DD(すでに日本時間の日付)を「12/10」にする */
export function formatDay(ymd: string): string {
  const [, m, d] = ymd.split("-");
  return `${Number(m)}/${Number(d)}`;
}

const SUIT_SYMBOLS: Record<string, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };

interface StoredCard {
  rank: string;
  suit: string;
}

interface StoredHand {
  cards: StoredCard[];
  doubled: boolean;
  status: string;
}

function parseJson<T>(text: string | null): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function formatCards(cards: StoredCard[]): string {
  return cards.map((c) => `${c.rank}${SUIT_SYMBOLS[c.suit] ?? "?"}`).join(" ");
}

/** ブラックジャックの手札(「A♠ K♥ BJ vs 親 10♦ 7♣」。スプリットしたハンドは / で区切る) */
function describeBlackjack(p: Play): string {
  const hands = parseJson<StoredHand[]>(p.player_cards);
  const dealer = parseJson<StoredCard[]>(p.dealer_cards);
  if (!Array.isArray(hands) || !Array.isArray(dealer)) return "—";
  const player = hands
    .map((h) => {
      const mark = h.status === "blackjack" ? " BJ" : h.doubled ? "(ダブル)" : "";
      return `${formatCards(h.cards)}${mark}`;
    })
    .join(" / ");
  return `${player} vs 親 ${formatCards(dealer)}`;
}

/** 勝負の中身を一言で(丁半: 「丁 → 4・6 (10)」、チンチロ: 「シゴロ vs 親 目」、BJ: 手札) */
export function describePlay(p: Play): string {
  if (p.outcome === "grant") return "帝愛ファイナンスから貸付";
  if (p.game === "blackjack") return describeBlackjack(p);
  if (p.game === "chohan") {
    const pick = p.pick === "cho" ? "丁" : p.pick === "han" ? "半" : "?";
    return p.die1 !== null && p.die2 !== null ? `${pick} → ${p.die1}・${p.die2}(${p.sum})` : pick;
  }
  if (!p.player_hand) return `親 ${handLabel(p.dealer_hand)} で決着`;
  return `${handLabel(p.player_hand)} vs 親 ${handLabel(p.dealer_hand)}`;
}
