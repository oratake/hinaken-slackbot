import type { StakeWindow } from "./repositories/blackjackGameRepository.js";
import type { DailyPlayCount, GameId, Play } from "./repositories/playStatsRepository.js";

/** 軍資金の推移に混ぜる返済(debt_repayments の行の一部)。 */
export interface RepaymentPoint {
  amount: number;
  /** 返済後の軍資金。 */
  balance_after: number;
  created_at: string;
}

export interface GameStats {
  /** 貸付を除いた勝負の数。 */
  plays: number;
  wins: number;
  losses: number;
  draws: number;
  /** wins / plays。勝負がなければ null。 */
  winRate: number | null;
  /** 勝負による増減の合計(貸付は含まない)。 */
  net: number;
  /** 1 回の勝負での最大の勝ち額(勝ちがなければ 0)。 */
  biggestWin: number;
  /** 1 回の勝負での最大の負け額(正の数。負けがなければ 0)。 */
  biggestLoss: number;
  /** 貸付を受けた回数。 */
  grants: number;
}

export interface BalancePoint {
  at: string;
  balance: number;
}

export interface PickStats {
  plays: number;
  wins: number;
}

/**
 * 勝負のクセ。役の出方のように確率で皆同じ値に収束するものではなく、
 * 本人の賭け方・遊び方で差が出る数字だけを集める(貸付は含まない)。
 */
export interface PlayStyle {
  /** 賭け金の平均。勝負がなければ null。 */
  avgBet: number | null;
  /** 勝負の直前の軍資金に対して、平均で何割を賭けたか。勝負がなければ null。 */
  avgBetRatio: number | null;
  /** 軍資金を全額賭けた勝負の回数と、そのうち勝った回数。 */
  allIn: PickStats;
  /** 最長の連勝・連敗(引き分けで途切れる)。 */
  longestWinStreak: number;
  longestLoseStreak: number;
  /** 軍資金の最高額と、初めてその額になった時刻。履歴がなければ null。 */
  peak: BalancePoint | null;
  /** 日本時間の時間帯(0〜23 時)ごとの勝負の数。 */
  hourly: number[];
}

export interface UserSummary {
  stats: Record<GameId | "total", GameStats>;
  /** 軍資金の推移(貸付・返済を含む)。先頭は最初の出来事の直前の残高。 */
  balanceHistory: BalancePoint[];
  style: PlayStyle;
  chohanPicks: { cho: PickStats; han: PickStats };
}

function emptyStats(): GameStats {
  return { plays: 0, wins: 0, losses: 0, draws: 0, winRate: null, net: 0, biggestWin: 0, biggestLoss: 0, grants: 0 };
}

function add(s: GameStats, p: Play): void {
  if (p.outcome === "grant") {
    s.grants++;
    return;
  }
  s.plays++;
  s.net += p.delta;
  if (p.outcome === "win") {
    s.wins++;
    s.biggestWin = Math.max(s.biggestWin, p.delta);
  } else if (p.outcome === "lose") {
    s.losses++;
    s.biggestLoss = Math.max(s.biggestLoss, -p.delta);
  } else {
    s.draws++;
  }
}

/**
 * 1 ユーザーの全履歴(古い順)から成績をまとめる。
 * 返済(古い順)は軍資金の推移にだけ時刻順で混ぜ、成績とクセには入れない。
 */
export function summarizeUser(plays: readonly Play[], repayments: readonly RepaymentPoint[] = []): UserSummary {
  const stats = { chohan: emptyStats(), chinchiro: emptyStats(), blackjack: emptyStats(), total: emptyStats() };
  const style: PlayStyle = {
    avgBet: null,
    avgBetRatio: null,
    allIn: { plays: 0, wins: 0 },
    longestWinStreak: 0,
    longestLoseStreak: 0,
    peak: null,
    hourly: Array.from({ length: 24 }, () => 0),
  };
  let betSum = 0;
  let ratioSum = 0;
  let ratioCount = 0;
  let winStreak = 0;
  let loseStreak = 0;
  const chohanPicks = { cho: { plays: 0, wins: 0 }, han: { plays: 0, wins: 0 } };
  const balanceHistory: BalancePoint[] = [];
  const pushBalance = (at: string, before: number, after: number) => {
    if (balanceHistory.length === 0) balanceHistory.push({ at, balance: before });
    balanceHistory.push({ at, balance: after });
  };
  let r = 0;
  /** at より前の返済を、軍資金の推移に足す */
  const flushRepayments = (at: string | null) => {
    for (; r < repayments.length && (at === null || repayments[r].created_at < at); r++) {
      const rep = repayments[r];
      pushBalance(rep.created_at, rep.balance_after + rep.amount, rep.balance_after);
    }
  };

  for (const p of plays) {
    flushRepayments(p.created_at);
    add(stats[p.game], p);
    add(stats.total, p);

    /** この勝負の直前の軍資金 */
    const before = p.balance_after - p.delta;
    pushBalance(p.created_at, before, p.balance_after);

    if (p.outcome === "grant") continue;

    betSum += p.bet;
    if (before > 0) {
      ratioSum += Math.min(1, p.bet / before);
      ratioCount++;
    }
    if (before > 0 && p.bet >= before) {
      style.allIn.plays++;
      if (p.outcome === "win") style.allIn.wins++;
    }
    winStreak = p.outcome === "win" ? winStreak + 1 : 0;
    loseStreak = p.outcome === "lose" ? loseStreak + 1 : 0;
    style.longestWinStreak = Math.max(style.longestWinStreak, winStreak);
    style.longestLoseStreak = Math.max(style.longestLoseStreak, loseStreak);
    style.hourly[jstHour(p.created_at)]++;

    if (p.game === "chohan" && p.pick) {
      chohanPicks[p.pick].plays++;
      if (p.outcome === "win") chohanPicks[p.pick].wins++;
    }
  }

  flushRepayments(null);

  for (const s of Object.values(stats)) {
    s.winRate = s.plays > 0 ? s.wins / s.plays : null;
  }
  const playCount = stats.total.plays;
  style.avgBet = playCount > 0 ? betSum / playCount : null;
  style.avgBetRatio = ratioCount > 0 ? ratioSum / ratioCount : null;
  for (const point of balanceHistory) {
    if (!style.peak || point.balance > style.peak.balance) style.peak = point;
  }
  return { stats, balanceHistory, style, chohanPicks };
}

/**
 * ブラックジャックの卓が賭け金を保留していた間に記録された残高へ、その保留額を足し戻す。
 * 卓の賭け金は開いた時点で残高から引くので、その間に遊んだ丁半・チンチロや返済の行は、
 * 保留額の分だけ少ない残高を記録している(#22)。卓そのものの行(isTable)は決着後の残高なので足さない。
 *
 * 保留額は卓の最終の総額で近似する。卓の途中でダブル・スプリットした場合、
 * それより前に記録された行では追加分だけ多めに見える。
 */
export function addPendingStakes<T extends { balance_after: number; created_at: string }>(
  rows: readonly T[],
  windows: readonly StakeWindow[],
  isTable: (row: T) => boolean = () => false,
): T[] {
  if (windows.length === 0) return [...rows];
  return rows.map((row) => {
    if (isTable(row)) return row;
    const held = windows
      .filter((w) => w.opened_at <= row.created_at && (w.closed_at === null || row.created_at < w.closed_at))
      .reduce((sum, w) => sum + w.stake, 0);
    return held === 0 ? row : { ...row, balance_after: row.balance_after + held };
  });
}

export const DAY_MS = 24 * 60 * 60 * 1000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** ISO 時刻の、日本時間での時(0〜23)。 */
function jstHour(iso: string): number {
  return new Date(new Date(iso).getTime() + JST_OFFSET_MS).getUTCHours();
}

/** 日本時間の日付 YYYY-MM-DD。 */
export function jstDate(d: Date): string {
  return new Date(d.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);
}

export interface DailySeries {
  date: string;
  chohan: number;
  chinchiro: number;
  blackjack: number;
}

/** today を含む直近 days 日を、勝負のない日も 0 で埋めて古い順に並べる。 */
export function fillDaily(rows: readonly DailyPlayCount[], days: number, today: Date): DailySeries[] {
  const byDate = new Map<string, DailySeries>();
  const series: DailySeries[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = jstDate(new Date(today.getTime() - i * DAY_MS));
    const entry = { date, chohan: 0, chinchiro: 0, blackjack: 0 };
    byDate.set(date, entry);
    series.push(entry);
  }
  for (const r of rows) {
    const entry = byDate.get(r.date);
    if (entry) entry[r.game] += r.count;
  }
  return series;
}

/** 日本時間の日付 YYYY-MM-DD の 0 時。 */
export function jstStartOfDay(date: string): Date {
  return new Date(`${date}T00:00:00+09:00`);
}
