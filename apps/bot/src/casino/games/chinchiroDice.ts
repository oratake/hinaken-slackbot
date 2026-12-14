import { CHINCHIRO_MAX_THROWS, CHINCHIRO_MULTIPLIERS } from "@slackbot/shared";
import type { DiceEffect, DieWeights } from "./chinchiroOmikuji.js";

export type HandKind = "pinzoro" | "zorome" | "shigoro" | "me" | "menashi" | "hifumi";

export interface Hand {
  kind: HandKind;
  /** ゾロ目の数字 / 目の数字(それ以外は 0)。 */
  value: number;
  label: string;
}

/** 1〜6 を返す。weights があればその重みで偏らせる。 */
export function rollDie(weights?: DieWeights): number {
  if (!weights) return Math.floor(Math.random() * 6) + 1;
  const total = weights.reduce((s, w) => s + w, 0);
  let r = Math.random() * total;
  for (let i = 0; i < 6; i++) {
    r -= weights[i];
    if (r < 0) return i + 1;
  }
  return 6;
}

function rollThree(weights?: DieWeights): number[] {
  return [rollDie(weights), rollDie(weights), rollDie(weights)];
}

export function diceEmoji(dice: number[]): string {
  return dice.map((d) => `:dice-${d}:`).join("");
}

/** 3 つの出目から役を判定する。 */
export function evaluateHand(dice: number[]): Hand {
  const [a, b, c] = [...dice].sort((x, y) => x - y);
  if (a === b && b === c) {
    return a === 1
      ? { kind: "pinzoro", value: 1, label: "ピンゾロ" }
      : { kind: "zorome", value: a, label: `${a}のゾロ目` };
  }
  if (a === 4 && b === 5 && c === 6) return { kind: "shigoro", value: 0, label: "シゴロ" };
  if (a === 1 && b === 2 && c === 3) return { kind: "hifumi", value: 0, label: "ヒフミ" };
  if (a === b) return { kind: "me", value: c, label: `${c}の目` };
  if (b === c) return { kind: "me", value: a, label: `${a}の目` };
  return { kind: "menashi", value: 0, label: "目なし" };
}

/** 役の強さ。大きいほど強い。 */
export function handRank(h: Hand): number {
  switch (h.kind) {
    case "pinzoro":
      return 100;
    case "zorome":
      return 90 + h.value;
    case "shigoro":
      return 80;
    case "me":
      return h.value;
    case "menashi":
      return 0;
    case "hifumi":
      return -1;
  }
}

/** 勝った側の役による倍率(ピンゾロ / ゾロ目 / シゴロ。値は shared のルール定数)。pinzoro で ピンゾロの倍率を差し替える。 */
export function winMultiplier(h: Hand, pinzoro: number = CHINCHIRO_MULTIPLIERS.pinzoro): number {
  if (h.kind === "pinzoro") return pinzoro;
  if (h.kind === "zorome" || h.kind === "shigoro") return CHINCHIRO_MULTIPLIERS[h.kind];
  return 1;
}

/** 負けた側の役による倍率(ヒフミは倍付け)。 */
export function loseMultiplier(h: Hand): number {
  return h.kind === "hifumi" ? CHINCHIRO_MULTIPLIERS.hifumi : 1;
}

export interface Turn {
  rolls: number[][];
  hand: Hand;
}

/** 役が出るまで最大 maxThrows 回振る(目なしのときのみ振り直し)。 */
export function playTurn(maxThrows = CHINCHIRO_MAX_THROWS, weights?: DieWeights): Turn {
  const rolls: number[][] = [];
  let hand: Hand = { kind: "menashi", value: 0, label: "目なし" };
  for (let i = 0; i < maxThrows; i++) {
    const dice = rollThree(weights);
    rolls.push(dice);
    hand = evaluateHand(dice);
    if (hand.kind !== "menashi") break;
  }
  return { rolls, hand };
}

export function formatTurn(turn: Turn): string {
  return turn.rolls
    .map((dice, i) => {
      const h = evaluateHand(dice);
      return i === turn.rolls.length - 1 ? `${diceEmoji(dice)} 【${turn.hand.label}】` : `${diceEmoji(dice)} (${h.label})`;
    })
    .join(" → ");
}

/** 親と子の役から勝敗と倍率を決める(子から見た結果)。 */
export function judge(
  dealer: Hand,
  player: Hand,
  effect: DiceEffect = {},
): { outcome: "win" | "lose" | "draw"; multiplier: number } {
  const d = handRank(dealer);
  const p = handRank(player);
  if (p > d) {
    const m = winMultiplier(player, effect.playerPinzoroMultiplier);
    return { outcome: "win", multiplier: Math.max(m, loseMultiplier(dealer)) };
  }
  if (p < d) return { outcome: "lose", multiplier: Math.max(winMultiplier(dealer), loseMultiplier(player)) };
  return { outcome: "draw", multiplier: 0 };
}
