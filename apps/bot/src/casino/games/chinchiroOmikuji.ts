/**
 * チンチロの「今日の賽」おみくじ。
 *
 * 引いた結果はユーザーごとに日本時間の 1 日固定で、その人のその日のチンチロにだけ効く。
 * 中身と確率は、くじ全体の子の期待値が公平な賽(-0.010)とほぼ同じになるように決めてある。
 * 超大吉「天運の賽」だけは少し子に甘く、くじ全体の平均は +0.005 ほどになる。
 */

/** サイコロ 1〜6 の出やすさ(相対値)。 */
export type DieWeights = readonly [number, number, number, number, number, number];

/** 賽が勝負に与える効果。指定のないものは通常どおり。 */
export interface DiceEffect {
  /** 子の出目の重み。 */
  playerWeights?: DieWeights;
  /** 親の出目の重み。 */
  dealerWeights?: DieWeights;
  /** 子が役を出すまで振れる回数(通常 3)。 */
  playerThrows?: number;
  /** 子がピンゾロで勝ったときの倍率(通常 5)。 */
  playerPinzoroMultiplier?: number;
}

export interface Omikuji {
  id: string;
  /** 大吉 / 中吉 / … */
  rank: string;
  name: string;
  description: string;
  /** 引かれやすさ(合計 100)。 */
  weight: number;
  effect: DiceEffect;
  /** その日の最初の無料のくじでしか出ない(引き直しでは出ない)。 */
  firstDrawOnly?: boolean;
  /** 引いた直後から、子の勝ちが 2 倍になる勝負の数。 */
  blessingGames?: number;
}

/** 超大吉「天運の賽」で勝ちが 2 倍になる勝負の数。 */
export const BLESSING_GAMES = 30;

export const OMIKUJI: readonly Omikuji[] = [
  {
    id: "tenun",
    rank: "超大吉",
    name: "天運の賽",
    description: `この先${BLESSING_GAMES}勝負、子の勝ちが2倍(その日最初のくじでしか出ない)`,
    weight: 3,
    effect: {},
    firstDrawOnly: true,
    blessingGames: BLESSING_GAMES,
  },
  {
    id: "kami",
    rank: "大吉",
    name: "神の賽",
    description: "子の4・5・6が出やすい",
    weight: 5,
    effect: { playerWeights: [1, 1, 1, 1.3, 1.3, 1.3] },
  },
  {
    id: "kaketa",
    rank: "中吉",
    name: "親の賽が欠けている",
    description: "親の1・2・3が出やすい",
    weight: 10,
    effect: { dealerWeights: [1.3, 1.3, 1.3, 1, 1, 1] },
  },
  {
    id: "roku",
    rank: "小吉",
    name: "六の賽",
    description: "子の6が出やすい",
    weight: 12,
    effect: { playerWeights: [1, 1, 1, 1, 1, 1.5] },
  },
  {
    id: "nebari",
    rank: "吉",
    name: "粘りの賽",
    description: "子だけ4回まで振れる",
    weight: 12,
    effect: { playerThrows: 4 },
  },
  {
    id: "ooana",
    rank: "吉",
    name: "大穴の賽",
    description: "子の1が出やすく、子のピンゾロは7倍付け",
    weight: 10,
    effect: { playerWeights: [1.5, 1, 1, 1, 1, 1], playerPinzoroMultiplier: 7 },
  },
  {
    id: "tada",
    rank: "末吉",
    name: "ただの賽",
    description: "いつもどおり",
    weight: 17,
    effect: {},
  },
  {
    id: "hifumi",
    rank: "凶",
    name: "ヒフミの賽",
    description: "子の1・2・3が出やすい",
    weight: 16,
    effect: { playerWeights: [1.3, 1.3, 1.3, 1, 1, 1] },
  },
  {
    id: "ikasama",
    rank: "大凶",
    name: "親がイカサマ",
    description: "親の4・5・6が出やすい",
    weight: 8,
    effect: { dealerWeights: [1, 1, 1, 1.3, 1.3, 1.3] },
  },
  {
    id: "tanki",
    rank: "大凶",
    name: "短気の賽",
    description: "子は2回までしか振れない",
    weight: 7,
    effect: { playerThrows: 2 },
  },
];

export function findOmikuji(id: string | null | undefined): Omikuji | undefined {
  return OMIKUJI.find((o) => o.id === id);
}

/**
 * 重みに従って 1 枚引く。random は [0, 1) を返す関数。
 * 引き直し(redraw)では、最初のくじでしか出ないもの(超大吉)を除いて引く。
 */
export function drawOmikuji(random: () => number = Math.random, redraw = false): Omikuji {
  const pool = redraw ? OMIKUJI.filter((o) => !o.firstDrawOnly) : OMIKUJI;
  const total = pool.reduce((s, o) => s + o.weight, 0);
  let r = random() * total;
  for (const o of pool) {
    r -= o.weight;
    if (r < 0) return o;
  }
  return pool[pool.length - 1];
}

/** 1 日に引き直せる回数。 */
export const MAX_REDRAWS = 4;

/** n 回目(1 始まり)の引き直しの最低額と、元の額にかける割合。 */
const OFFERING_MINIMUMS = [1, 2, 4, 8] as const;
const OFFERING_RATES = [0.05, 0.1, 0.2, 0.4] as const;

/**
 * n 回目(1 始まり)の引き直しの賽銭。
 * 元の額は「その日に最初にくじを引いたときの軍資金」と「今の軍資金」の多いほう。
 * 賽銭で減った分が元の額に反映されないので、回を重ねるほど確実に高くなる。
 */
export function offeringFor(n: number, firstBalance: number, currentBalance: number): number {
  const i = n - 1;
  if (i < 0 || i >= MAX_REDRAWS) throw new RangeError(`redraw ${n} is out of range`);
  const base = Math.max(firstBalance, currentBalance);
  return Math.max(OFFERING_MINIMUMS[i], Math.ceil(base * OFFERING_RATES[i]));
}

/** 「【大吉】神の賽」の形。 */
export function omikujiLabel(o: Omikuji): string {
  return `【${o.rank}】${o.name}`;
}
