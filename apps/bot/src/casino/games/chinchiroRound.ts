import { CHINCHIRO_MAX_THROWS } from "@slackbot/shared";
import { handRank, judge, loseMultiplier, playTurn, winMultiplier, type Turn, type Hand } from "./chinchiroDice.js";
import type { DiceEffect, Omikuji } from "./chinchiroOmikuji.js";

const goals: Record<string, [number, string, string]> = {
  tenun: [13, "30戦以内に13勝", "天命"],
  kami: [2, "シゴロ2回", "天照"],
  kaketa: [2, "親ヒフミ2回", "崩壊"],
  roku: [1, "666または40戦", "悪魔"],
  nebari: [1, "4投目で勝利", "不屈"],
  ooana: [2, "ゾロ目以上2回", "黄金"],
  tada: [13, "13勝", "大器晩成"],
  hifumi: [2, "ヒフミ2回", "逆天"],
  ikasama: [5, "親特殊役で5敗", "断罪"],
  tanki: [6, "1投目で6勝", "一撃必殺"],
};
export function goal(id: string) {
  return goals[id][1];
}
export function newPlayer(date: string, redraws: number) {
  return { date, redraws, games: 0, progress: 0, awakened: false, left: 0, bonus: false,
    hidden: "", shields: 0, losses: 0 };
}
type Player = ReturnType<typeof newPlayer>;
function special(hand?: Hand) {
  return !!hand && handRank(hand) >= 80;
}
function six(hand?: Hand) {
  return hand?.kind === "zorome" && hand.value === 6;
}
function advance(state: Player, id: string, dealer: Hand, original: Turn | null, won: boolean,
  lost: boolean, originalWin: boolean, event: string | undefined, random: () => number, lines: string[]) {
  if (!id || state.awakened) return false;
  const hand = original?.hand;
  const qualifies: Record<string, boolean> = {
    tenun: state.games <= 30 && won,
    kami: hand?.kind === "shigoro",
    kaketa: dealer.kind === "hifumi",
    roku: six(hand) || state.games >= 40,
    nebari: original?.rolls.length === 4 && originalWin,
    ooana: hand?.kind === "zorome" || hand?.kind === "pinzoro",
    tada: won,
    hifumi: hand?.kind === "hifumi",
    ikasama: special(dealer) && lost,
    tanki: original?.rolls.length === 1 && originalWin,
  };
  const [target, condition, name] = goals[id];
  if (qualifies[id]) state.progress += event === "大開運祭" ? 2 : 1;
  if (state.progress < target) {
    const progress = id === "roku" ? state.games + "/40戦" : state.progress + "/" + target;
    lines.push(`覚醒条件：${condition}（${id === "tenun" && state.games >= 30 ? "終了" : progress}）`);
    return false;
  }
  state.awakened = true;
  state.left = id === "tenun" ? 5 : 7;
  state.bonus = true;
  if (random() < .12) {
    const r = random();
    state.hidden = r < .35 ? "強欲" : r < .60 ? "不死" : r < .80 ? "豪運" : r < .95 ? "神託" : "全知全能";
    state.shields = 3;
  }
  lines.push(`🔥 ${state.hidden ? "裏覚醒・" + state.hidden : "覚醒"}！ ${name}の賽 ・ 次の${state.left}戦、初勝利は最低5倍`);
  return true;
}

function rescueOdds(dealer: Hand, child?: Hand) {
  if (dealer.kind === "pinzoro") return .50;
  if (dealer.kind === "zorome") return .22;
  if (dealer.kind === "shigoro") return .13;
  if (child?.kind === "hifumi") return .18;
  return child?.kind === "menashi" ? .10 : .07;
}

export function playRound(state: Player, omikuji: Omikuji | undefined, blessed: boolean,
  event: string | undefined, random: () => number) {
  const lines: string[] = event ? ["開催中：" + event] : [];
  const id = omikuji?.id ?? "";
  const domain = event === "神域";
  const awake = state.left > 0 || domain;
  const ability = awake ? id : "";
  const has = (name: string) => state.left > 0 && (state.hidden === name || state.hidden === "全知全能");
  const effect: DiceEffect = { ...omikuji?.effect };
  if (domain && id === "ikasama") delete effect.dealerWeights;
  if (ability === "roku") effect.playerWeights = [1,1,1,1,1,2];
  if (ability === "nebari") effect.playerThrows = 5;
  const dealer = playTurn(CHINCHIRO_MAX_THROWS, effect.dealerWeights);
  const parent = dealer.hand;
  const roll = () => playTurn(effect.playerThrows ?? CHINCHIRO_MAX_THROWS, effect.playerWeights);
  const reverse = (turn: Turn) => ability === "hifumi" && turn.hand.kind === "hifumi";
  const rank = (turn: Turn) => reverse(turn) ? 101 : handRank(turn.hand);
  function compare(turn: Turn) {
    if (reverse(turn)) return { outcome: "win" as const, multiplier: 10 };
    return judge(parent, turn.hand, effect);
  }
  const original = parent.kind === "me" ? roll() : null;
  let player = original;
  let result: ReturnType<typeof judge> = original ? compare(original) : special(parent)
    ? { outcome: "lose", multiplier: winMultiplier(parent) }
    : { outcome: "win", multiplier: loseMultiplier(parent) };
  const originalWin = result.outcome === "win";
  let dice = 0;
  let stars = 0;
  let stolen = false;
  if (ability === "ikasama" && special(parent) && random() < .30) {
    result = { outcome: "win", multiplier: winMultiplier(parent) };
    player = dealer;
    stolen = true;
    lines.push("断罪！ 親の役を奪った！");
  }
  const odds = domain ? .50 : rescueOdds(parent, player?.hand) *
    (event === "死者の逆襲" ? 3 : 1) * (has("豪運") ? 3 : 1);
  if (result.outcome === "lose" && random() < odds) {
    const r = random();
    stars = r < .45 ? 1 : r < .76 ? 2 : r < .86 ? 3 : r < .95 ? 4 : 5;
    const names = ["", "悪あがき", "背水の陣", "下剋上", "倍返し", "神の介入"];
    lines.push(`⚡ ★${stars} ${names[stars]}！`);
    if (stars <= 2) {
      const attempts = Array.from({length: stars === 1 ? 1 : 3}, roll);
      const best = attempts.reduce((a,b) => rank(a) >= rank(b) ? a : b);
      lines.push("再挑戦：" + attempts.map(t => t.hand.label).join(" / "));
      const retry = compare(best);
      if (retry.outcome === "win") {
        result = retry;
        player = best;
      } else lines.push("逆転失敗");
    } else if (stars === 3) {
      player = dealer;
      stolen = true;
      result = { outcome: "win", multiplier: result.multiplier };
      lines.push("親の役を奪って逆転！");
    } else if (stars === 4) {
      result = { outcome: "win", multiplier: Math.max(10, 2 * result.multiplier) };
      player = null;
    } else {
      player = { rolls: [[1,1,1]], hand: {kind: "pinzoro", value: 1, label: "神のピンゾロ"} };
      result = { outcome: "win", multiplier: 30 };
      dice = 3;
    }
  }
  if (result.outcome === "lose" && has("不死") && state.shields > 0) {
    state.shields--;
    result = { outcome: "draw", multiplier: 0 };
    lines.push(`不死で敗北無効 ・ あと${state.shields}回`);
  }
  const won = result.outcome === "win";
  const revived = stars > 0 && won;
  const hand = player?.hand;
  const kind = hand?.kind;
  const top = kind === "pinzoro" || kind === "zorome";
  const throws = stolen ? original?.rolls.length : player?.rolls.length;
  const double = blessed && ability !== "tenun";
  if (won) {
    let pay = result.multiplier;
    if (ability === "hifumi" && kind === "hifumi") lines.push("逆ヒフミ！ 10倍");
    if (ability === "kami" && kind === "shigoro") pay = Math.max(pay, 6);
    if (ability === "kaketa" && parent.kind === "menashi") pay = Math.max(pay, 3);
    if (ability === "roku" && six(hand)) pay = Math.max(pay, 66);
    if (ability === "nebari" && throws === 5) pay = Math.max(pay, 5);
    if (ability === "ooana" && kind === "pinzoro") pay = Math.max(pay, 15);
    if (event === "灼熱祭" && kind === "shigoro") pay = Math.max(pay, 10);
    if (event === "ゾロ目祭" && kind === "zorome") pay = Math.max(pay, 15);
    if (event === "悪魔の宴" && six(hand)) pay = Math.max(pay, 66);
    if (ability === "tenun") pay *= 3;
    if (ability === "tada" && random() < .20) pay *= 3;
    if (ability === "tanki" && throws === 1) pay *= 3;
    if (top && domain) pay *= 2;
    if (top && has("強欲")) pay *= 2;
    if (event === "雷神襲来" && random() < .10) pay *= 5;
    if (state.left && state.bonus) {
      const r = random();
      const floor = r < .55 ? 5 : r < .90 ? 10 : r < .99 ? 30 : 100;
      lines.push(`🎁 覚醒初勝利！ 最低${floor}倍`);
      pay = Math.max(pay, floor);
      state.bonus = false;
    }
    result.multiplier = Math.min(double ? 50 : 100, pay);
    if (kind === "pinzoro") {
      dice = Math.max(dice, domain ? 6 : ability === "ooana" ? 3 : 1);
      if (event === "神降ろし") dice += 2;
    }
    if (has("神託") && random() < .05) dice++;
  }
  state.games++;
  state.losses = result.outcome === "lose" ? state.losses + 1 : 0;
  if (state.left > 0) {
    state.left--;
    lines.push(`${goals[id][2]}の賽 ${state.hidden} ・ 残り${state.left}戦`);
  }
  const awakened = advance(state, id, parent, original, won, result.outcome === "lose", originalWin, event, random, lines);
  const damage = kind === "pinzoro" ? 50 : kind === "zorome" ? 20 : kind === "shigoro" ? 10
    : hand?.kind === "me" ? hand.value : parent.kind === "hifumi" ? 5 : 1;
  return { dealer, player, result, dice: Math.min(6,dice), lines, double, stars, revived, awakened,
    hidden: awakened && !!state.hidden, damage: won ? damage + (revived ? 10 : 0) : 0 };
}
