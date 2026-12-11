import {
  UserBalanceRepository,
  ChinchiroHistoryRepository,
  ChinchiroOmikujiRepository,
  ChinchiroJackpotRepository,
  jstDate,
} from "@slackbot/db";
import type { BotMethod, MethodContext, MethodResult } from "./base.js";
import {
  MAX_REDRAWS,
  drawOmikuji,
  findOmikuji,
  offeringFor,
  omikujiLabel,
  type DiceEffect,
  type DieWeights,
  type Omikuji,
} from "./chinchiroOmikuji.js";
import {
  JACKPOT_BET_CAP,
  JACKPOT_DIE_FACE,
  JACKPOT_MINIMUM,
  addOffering,
  contribute,
  jackpotPayout,
} from "./chinchiroJackpot.js";

const BET_RE = /^チンチロ(?:リン)?[:：]\s*\$\s*(\d+)\s*$/;
const BALANCE_RE = /^チンチロ(?:リン)?[:：]\s*軍資金\s*$/;
const OMIKUJI_RE = /^チンチロ(?:リン)?[:：]\s*おみくじ\s*$/;
const REDRAW_RE = /^チンチロ(?:リン)?[:：]\s*引き直し\s*$/;
const JACKPOT_RE = /^チンチロ(?:リン)?[:：]\s*賽銭箱\s*$/;

/** 勝負の結果を配信する胴元(通常返信の差出人)。 */
const HOUSE_USERNAME = "地下チンチロ会場";
const HOUSE_ICON_EMOJI = ":game_die:";

/** 「今日の賽」おみくじの差出人。 */
const SHRINE_USERNAME = "賽の神社";
const SHRINE_ICON_EMOJI = ":shinto_shrine:";

/** 軍資金が $0 になったユーザーへの救済貸付を行う団体(丁半と共通)。 */
const TEIAI_USERNAME = "帝愛ファイナンス株式会社";
const TEIAI_ICON_EMOJI = ":teiai_group:";

/** 救済貸付額($0 になったユーザーに $1 が下賜される)。 */
const GRANT_AMOUNT = 1;

/** 役が出るまで振り直せる回数。 */
const MAX_THROWS = 3;

export type HandKind = "pinzoro" | "zorome" | "shigoro" | "me" | "menashi" | "hifumi";

export interface Hand {
  kind: HandKind;
  /** ゾロ目の数字 / 目の数字(それ以外は 0)。 */
  value: number;
  label: string;
}

/** 1〜6 を返す。weights があればその重みで偏らせる。 */
function rollDie(weights?: DieWeights): number {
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

function fmt(n: number): string {
  return `$${n.toLocaleString("en-US")}`;
}

function diceEmoji(dice: number[]): string {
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
function handRank(h: Hand): number {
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

/** 勝った側の役による倍率(ピンゾロ5倍 / ゾロ目3倍 / シゴロ2倍)。pinzoro で ピンゾロの倍率を差し替える。 */
function winMultiplier(h: Hand, pinzoro = 5): number {
  if (h.kind === "pinzoro") return pinzoro;
  if (h.kind === "zorome") return 3;
  if (h.kind === "shigoro") return 2;
  return 1;
}

/** 負けた側の役による倍率(ヒフミは2倍付け)。 */
function loseMultiplier(h: Hand): number {
  return h.kind === "hifumi" ? 2 : 1;
}

interface Turn {
  rolls: number[][];
  hand: Hand;
}

/** 役が出るまで最大 maxThrows 回振る(目なしのときのみ振り直し)。 */
function playTurn(maxThrows = MAX_THROWS, weights?: DieWeights): Turn {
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

function formatTurn(turn: Turn): string {
  return turn.rolls
    .map((dice, i) => {
      const h = evaluateHand(dice);
      return i === turn.rolls.length - 1 ? `${diceEmoji(dice)} 【${turn.hand.label}】` : `${diceEmoji(dice)} (${h.label})`;
    })
    .join(" → ");
}

type Settlement =
  | { insufficient: true; balance: number }
  | {
      insufficient: false;
      dealer: Turn;
      /** 親の役で即決着した場合は null。 */
      player: Turn | null;
      outcome: "win" | "lose" | "draw";
      multiplier: number;
      delta: number;
      /** 精算後(貸付前)の残高。 */
      balanceAfterBet: number;
      granted: boolean;
      omikuji: Omikuji | undefined;
      /** 超大吉「天運の賽」が効いた勝負なら、この勝負のあとに残る回数。効いていなければ null。 */
      blessingLeft: number | null;
      /** 子がピンゾロで勝ったときに振った神の賽と、受け取った額(はずれは 0)。振っていなければ null。 */
      jackpot: { die: number; payout: number; poolAfter: number } | null;
    };

/** 親と子の役から勝敗と倍率を決める(子から見た結果)。 */
function judge(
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

export const chinchiroMethod: BotMethod = {
  id: "chinchiro",
  label: "チンチロリン",

  match(text: string): boolean {
    const t = text.trim();
    return BET_RE.test(t) || BALANCE_RE.test(t) || OMIKUJI_RE.test(t) || REDRAW_RE.test(t) || JACKPOT_RE.test(t);
  },

  async execute(text: string, ctx: MethodContext): Promise<MethodResult | void> {
    const t = text.trim();
    const userId = ctx.event.user;
    const channelId = ctx.event.channel;

    if (BALANCE_RE.test(t)) {
      if (!userId) return { text: "ユーザーを特定できませんでした。" };
      const balance = new UserBalanceRepository(ctx.db).get(userId);
      return { text: `軍資金: ${fmt(balance)}`, username: HOUSE_USERNAME, iconEmoji: HOUSE_ICON_EMOJI };
    }

    if (OMIKUJI_RE.test(t) || REDRAW_RE.test(t)) {
      if (!userId) return { text: "ユーザーを特定できませんでした。" };
      return { ...omikujiReply(ctx, userId, REDRAW_RE.test(t)), username: SHRINE_USERNAME, iconEmoji: SHRINE_ICON_EMOJI };
    }

    if (JACKPOT_RE.test(t)) {
      return { text: jackpotInfo(ctx), username: SHRINE_USERNAME, iconEmoji: SHRINE_ICON_EMOJI };
    }

    const m = BET_RE.exec(t);
    if (!m) return { text: "不正な入力です。" };
    if (!userId || !channelId) return { text: "ユーザーを特定できませんでした。" };

    const bet = parseInt(m[1], 10);
    if (bet < 1) return { text: "賭け金は$1以上で入力してください。" };

    const balanceRepo = new UserBalanceRepository(ctx.db);
    const historyRepo = new ChinchiroHistoryRepository(ctx.db);
    const omikujiRepo = new ChinchiroOmikujiRepository(ctx.db);
    const jackpotRepo = new ChinchiroJackpotRepository(ctx.db);
    const today = jstDate(new Date());

    const settlement = ctx.db.transaction((): Settlement => {
      const balance = balanceRepo.get(userId);
      if (bet > balance) return { insufficient: true, balance };

      const omikujiRow = omikujiRepo.get(userId, today);
      const omikuji = findOmikuji(omikujiRow?.omikuji);
      const effect: DiceEffect = omikuji?.effect ?? {};
      const blessed = omikujiRow !== undefined && omikujiRow.blessing_left > 0;

      // 親(Bot)が先に振る。
      // ピンゾロ・ゾロ目・シゴロ → 親の総取り / ヒフミ・目なし → 親の総負け。
      // 目が出た場合のみ子が振って勝負する。
      const dealer = playTurn(MAX_THROWS, effect.dealerWeights);
      let player: Turn | null = null;
      let result: { outcome: "win" | "lose" | "draw"; multiplier: number };
      switch (dealer.hand.kind) {
        case "pinzoro":
        case "zorome":
        case "shigoro":
          result = { outcome: "lose", multiplier: winMultiplier(dealer.hand) };
          break;
        case "hifumi":
        case "menashi":
          result = { outcome: "win", multiplier: loseMultiplier(dealer.hand) };
          break;
        case "me":
          player = playTurn(effect.playerThrows ?? MAX_THROWS, effect.playerWeights);
          result = judge(dealer.hand, player.hand, effect);
          break;
      }

      // 負けは手持ちの軍資金を上限とする(マイナスにはならない)。
      // 天運の賽が効いている間は、勝ちが 2 倍。
      const delta =
        result.outcome === "win"
          ? bet * result.multiplier * (blessed ? 2 : 1)
          : result.outcome === "lose"
            ? -Math.min(bet * result.multiplier, balance)
            : 0;

      // 賽銭箱: 負けた額の一部が貯まる。子がピンゾロで勝ったら神の賽を振る。
      let pot = jackpotRepo.get();
      if (delta < 0) pot = contribute(pot, -delta);
      let jackpot: { die: number; payout: number; poolAfter: number } | null = null;
      if (result.outcome === "win" && player?.hand.kind === "pinzoro") {
        const die = rollDie();
        let payout = 0;
        if (die === JACKPOT_DIE_FACE) {
          const paid = jackpotPayout(pot.pool, bet);
          payout = paid.payout;
          pot = {
            ...pot,
            pool: paid.poolAfter,
            last_user_id: userId,
            last_amount: payout,
            last_won_at: new Date().toISOString(),
          };
        }
        jackpot = { die, payout, poolAfter: pot.pool };
      }
      if (delta < 0 || jackpot?.payout) jackpotRepo.save(pot);

      let blessingLeft: number | null = null;
      if (blessed && omikujiRow) {
        const { updated_at: _updatedAt, ...row } = omikujiRow;
        blessingLeft = row.blessing_left - 1;
        omikujiRepo.save({ ...row, blessing_left: blessingLeft });
      }

      const totalDelta = delta + (jackpot?.payout ?? 0);
      const balanceAfterBet = balance + totalDelta;

      historyRepo.record({
        user_id: userId,
        channel_id: channelId,
        bet,
        dealer_rolls: dealer.rolls,
        dealer_hand: dealer.hand.kind,
        player_rolls: player?.rolls ?? [],
        player_hand: player?.hand.kind ?? "",
        outcome: result.outcome,
        delta: totalDelta,
        balance_after: balanceAfterBet,
        omikuji: omikuji?.id ?? null,
        jackpot: jackpot?.payout || null,
      });

      let finalBalance = balanceAfterBet;
      let granted = false;
      if (balanceAfterBet === 0) {
        finalBalance = GRANT_AMOUNT;
        granted = true;
        historyRepo.record({
          user_id: userId,
          channel_id: channelId,
          bet: 0,
          dealer_rolls: [],
          dealer_hand: "",
          player_rolls: [],
          player_hand: "",
          outcome: "grant",
          delta: GRANT_AMOUNT,
          balance_after: finalBalance,
        });
      }

      balanceRepo.set(userId, finalBalance);
      return {
        insufficient: false,
        dealer,
        player,
        outcome: result.outcome,
        multiplier: result.multiplier,
        delta,
        balanceAfterBet,
        granted,
        omikuji,
        blessingLeft,
        jackpot,
      };
    });

    if (settlement.insufficient) {
      return {
        text: `軍資金が不足しています(現在 ${fmt(settlement.balance)})。`,
        username: HOUSE_USERNAME,
        iconEmoji: HOUSE_ICON_EMOJI,
      };
    }

    const { omikuji, blessingLeft, jackpot } = settlement;
    const lines = [`<@${userId}> 賭け金 ${fmt(bet)}`];
    if (omikuji) {
      lines.push(
        blessingLeft === null
          ? `今日の賽: ${omikujiLabel(omikuji)}`
          : `今日の賽: ${omikujiLabel(omikuji)} 天運 あと${blessingLeft}回`,
      );
    }
    lines.push(`親: ${formatTurn(settlement.dealer)}`);
    if (settlement.player) {
      lines.push(`子: ${formatTurn(settlement.player)}`);
    } else {
      lines.push(`子: (親の${settlement.dealer.hand.label}で決着)`);
    }
    if (jackpot) {
      lines.push(
        jackpot.payout > 0
          ? `神の賽: ${diceEmoji([jackpot.die])} 賽銭箱が開いた！ +${fmt(jackpot.payout)}`
          : `神の賽: ${diceEmoji([jackpot.die])} 賽銭箱は開かなかった`,
      );
    }
    const balanceText = `軍資金 ${fmt(settlement.balanceAfterBet)}`;
    if (settlement.outcome === "win") {
      const blessing = blessingLeft === null ? "" : " 天運で2倍";
      lines.push(`子の勝ち :tada: ${settlement.multiplier}倍付け${blessing} +${fmt(settlement.delta)} / ${balanceText}`);
    } else if (settlement.outcome === "lose") {
      lines.push(`親の勝ち ${settlement.multiplier}倍付け -${fmt(-settlement.delta)} / ${balanceText}`);
    } else {
      lines.push(`引き分け / ${balanceText}`);
    }

    await ctx.client.chat.postMessage({
      channel: channelId,
      text: lines.join("\n"),
      username: HOUSE_USERNAME,
      icon_emoji: HOUSE_ICON_EMOJI,
    } as never);

    if (jackpot && jackpot.payout > 0) {
      await ctx.client.chat.postMessage({
        channel: channelId,
        text: `:shinto_shrine: <@${userId}> が賽銭箱を開けました！ ${fmt(jackpot.payout)} を受け取りました(賽銭箱の残り ${fmt(jackpot.poolAfter)})`,
        username: SHRINE_USERNAME,
        icon_emoji: SHRINE_ICON_EMOJI,
      } as never);
    }

    if (settlement.granted) {
      await ctx.client.chat.postMessage({
        channel: channelId,
        text: `${TEIAI_USERNAME} から軍資金の貸付がされました。 金:${fmt(GRANT_AMOUNT)}`,
        username: TEIAI_USERNAME,
        icon_emoji: TEIAI_ICON_EMOJI,
      } as never);
    }
  },
};

function describe(o: Omikuji, blessingLeft = 0): string {
  const blessing = blessingLeft > 0 ? `\n天運 あと${blessingLeft}回` : "";
  return `${omikujiLabel(o)}\n${o.description}${blessing}`;
}

/** `チンチロ：賽銭箱` の返信。 */
function jackpotInfo(ctx: MethodContext): string {
  const pot = new ChinchiroJackpotRepository(ctx.db).get();
  const lines = [
    `賽銭箱: ${fmt(pot.pool)}`,
    `子がピンゾロで勝つと神の賽を振り、${JACKPOT_DIE_FACE}が出たら賽銭箱を受け取れます(賭け金の${JACKPOT_BET_CAP}倍まで、最低 ${fmt(JACKPOT_MINIMUM)})。`,
  ];
  if (pot.last_user_id && pot.last_amount !== null && pot.last_won_at) {
    lines.push(`前回: <@${pot.last_user_id}> が ${fmt(pot.last_amount)}(${jstDate(new Date(pot.last_won_at))})`);
  }
  return lines.join("\n");
}

/** 次の引き直しの案内。引き直せないときは理由を返す。 */
function redrawGuide(redraws: number, firstBalance: number, balance: number): string {
  if (redraws >= MAX_REDRAWS) return "本日の引き直しは終わりです。";
  const cost = offeringFor(redraws + 1, firstBalance, balance);
  const left = `あと${MAX_REDRAWS - redraws}回`;
  if (balance - cost < 1) return `引き直しの賽銭 ${fmt(cost)} を納めると軍資金が残らないので、引き直せません(${left})。`;
  return `引き直し: 賽銭 ${fmt(cost)}(${left}) \`チンチロ：引き直し\``;
}

/**
 * おみくじを引く / 引き直す。
 * 引いていない日は、どちらのコマンドでも無料で 1 回目を引く。
 * 引いた後の「おみくじ」は今日の結果の表示だけ。
 */
function omikujiReply(ctx: MethodContext, userId: string, redraw: boolean): MethodResult {
  const today = jstDate(new Date());
  const balanceRepo = new UserBalanceRepository(ctx.db);
  const omikujiRepo = new ChinchiroOmikujiRepository(ctx.db);
  const jackpotRepo = new ChinchiroJackpotRepository(ctx.db);

  return ctx.db.transaction((): MethodResult => {
    const balance = balanceRepo.get(userId);
    const row = omikujiRepo.get(userId, today);

    if (!row) {
      const drawn = drawOmikuji();
      const blessingLeft = drawn.blessingGames ?? 0;
      omikujiRepo.save({
        user_id: userId,
        date: today,
        omikuji: drawn.id,
        redraws: 0,
        first_balance: balance,
        offering_total: 0,
        blessing_left: blessingLeft,
      });
      return {
        text: [`<@${userId}> 今日の賽は…`, describe(drawn, blessingLeft), redrawGuide(0, balance, balance)].join("\n"),
      };
    }

    const current = findOmikuji(row.omikuji) ?? drawOmikuji();
    if (!redraw) {
      return {
        text: [
          `<@${userId}> 今日の賽`,
          describe(current, row.blessing_left),
          redrawGuide(row.redraws, row.first_balance, balance),
        ].join("\n"),
      };
    }

    if (row.redraws >= MAX_REDRAWS) {
      return { text: `<@${userId}> 本日の引き直しは終わりです。今日の賽は ${omikujiLabel(current)} のままです。` };
    }
    const n = row.redraws + 1;
    const cost = offeringFor(n, row.first_balance, balance);
    // 賽銭で $0 にはできない($0 からの貸付で無限に引き直せないようにする)。
    if (balance - cost < 1) {
      return {
        text: `<@${userId}> 賽銭 ${fmt(cost)} を納めると軍資金(${fmt(balance)})が残らないので、引き直せません。`,
      };
    }

    const after = balance - cost;
    balanceRepo.set(userId, after);
    jackpotRepo.save(addOffering(jackpotRepo.get(), cost));
    // 引き直しでは超大吉は出ない。天運の賽を引き直したら、残りの回数も消える。
    const drawn = drawOmikuji(Math.random, true);
    omikujiRepo.save({
      user_id: userId,
      date: today,
      omikuji: drawn.id,
      redraws: n,
      first_balance: row.first_balance,
      offering_total: row.offering_total + cost,
      blessing_left: 0,
    });
    return {
      text: [
        `<@${userId}> 賽銭 ${fmt(cost)} を納めました(軍資金 ${fmt(after)})。賽銭は賽銭箱に貯まります。`,
        "今日の賽は…",
        describe(drawn),
        redrawGuide(n, row.first_balance, after),
      ].join("\n"),
    };
  });
}
