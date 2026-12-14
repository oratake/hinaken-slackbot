import { eq } from "drizzle-orm";
import { chinchiroHistory, chinchiroReplays } from "@slackbot/db";
import { currentEvent, loadState, playRaid, saveState, updateEvents, type Room } from "./chinchiroEvents.js";
import { goal, newPlayer, playRound } from "./chinchiroRound.js";
import { diceEmoji, formatTurn, rollDie, type Turn } from "./chinchiroDice.js";
export { evaluateHand, type HandKind, type Hand } from "./chinchiroDice.js";
import {
  UserBalanceRepository,
  EventRepository,
  ChinchiroHistoryRepository,
  ChinchiroOmikujiRepository,
  ChinchiroJackpotRepository,
  jstDate,
} from "@slackbot/db";
import type { BotMethod, MethodContext, MethodResult } from "../../method.js";
import { GRANT_AMOUNT } from "@slackbot/shared";
import { fmt, needsGrant, pendingStake, postGrant } from "../bank.js";
import {
  MAX_REDRAWS,
  drawOmikuji,
  findOmikuji,
  offeringFor,
  omikujiLabel,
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
const OMIKUJI_RE = /^チンチロ(?:リン)?[:：]\s*おみくじ\s*$/;
const REDRAW_RE = /^チンチロ(?:リン)?[:：]\s*引き直し\s*$/;
const JACKPOT_RE = /^チンチロ(?:リン)?[:：]\s*賽銭箱\s*$/;

/** 勝負の結果を配信する胴元(通常返信の差出人)。 */
const HOUSE_USERNAME = "地下チンチロ会場";
const HOUSE_ICON_EMOJI = ":game_die:";

/** 「今日の賽」おみくじの差出人。 */
const SHRINE_USERNAME = "賽の神社";
const SHRINE_ICON_EMOJI = ":shinto_shrine:";

type Settlement =
  | { insufficient: true; balance: number }
  | {
      insufficient: false;
      gameId: number;
      round: ReturnType<typeof playRound>;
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
      jackpot: { rolls: number[]; payout: number; poolAfter: number } | null;
    };

export const chinchiroMethod: BotMethod = {
  id: "chinchiro",
  match(text: string): boolean {
    const t = text.trim();
    return BET_RE.test(t) || OMIKUJI_RE.test(t) || REDRAW_RE.test(t) || JACKPOT_RE.test(t);
  },

  async execute(text: string, ctx: MethodContext): Promise<MethodResult | void> {
    const t = text.trim();
    const userId = ctx.event.user;
    const channelId = ctx.event.channel;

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

    return wager(ctx, userId, channelId, bet);
  },
};

export async function wager(ctx: MethodContext, userId: string, channelId: string, bet: number, source?: number): Promise<MethodResult | void> {
  const balanceRepo = new UserBalanceRepository(ctx.db);
  const historyRepo = new ChinchiroHistoryRepository(ctx.db);
  const omikujiRepo = new ChinchiroOmikujiRepository(ctx.db);
  const jackpotRepo = new ChinchiroJackpotRepository(ctx.db);
  const today = jstDate(new Date());

  const settlement = ctx.db.transaction((): Settlement | string => {
    const eventId = ctx.event.event_id;
    const events = new EventRepository(ctx.db);
    if (eventId && events.has(eventId)) return "";
    if (source !== undefined) {
      const game = ctx.db.select().from(chinchiroHistory).where(eq(chinchiroHistory.id, source)).get();
      if (!game || game.user_id !== userId || game.channel_id !== channelId || game.bet !== bet || bet < 1)
        return "この再戦ボタンは勝負した本人だけが使えます。";
      if (ctx.db.select().from(chinchiroReplays).where(eq(chinchiroReplays.source_id, source)).get())
        return "再戦済みです。新しい結果からもう一度どうぞ。";
    }
    const balance = balanceRepo.get(userId);
    if (bet > balance) return { insufficient: true, balance };

    const omikujiRow = omikujiRepo.get(userId, today);
    const omikuji = findOmikuji(omikujiRow?.omikuji);
    const blessed = (omikujiRow?.blessing_left ?? 0) > 0;
    const now = Date.now();
    const roomKey = "room:" + channelId;
    const userKey = "player:" + userId;
    const room = loadState<Room>(ctx.db, roomKey, {games: 0});
    const fresh = newPlayer(today, omikujiRow?.redraws ?? -1);
    let state = loadState(ctx.db, userKey, fresh);
    if (state.date !== today) state = fresh;
    else if (state.redraws !== fresh.redraws) {
      state = { ...fresh, awakened: state.awakened, losses: state.losses };
    }
    const event = currentEvent(room, userId, now);
    const round = playRound(state, omikuji, blessed, event, Math.random);
    const { dealer, player, result } = round;
    const delta =
      result.outcome === "win"
        ? bet * result.multiplier * (round.double ? 2 : 1)
        : result.outcome === "lose"
          ? -Math.min(bet * result.multiplier, balance)
          : 0;

    // 賽銭箱: 負けた額の一部が貯まる。子がピンゾロで勝ったら神の賽を振る。
    let pot = jackpotRepo.get();
    if (delta < 0) pot = contribute(pot, -delta);
    let jackpot: { rolls: number[]; payout: number; poolAfter: number } | null = null;
    if (round.dice) {
      const rolls = Array.from({length: round.dice}, () => rollDie());
      let payout = 0;
      if (rolls.includes(JACKPOT_DIE_FACE)) {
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
      jackpot = { rolls, payout, poolAfter: pot.pool };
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

    const game = historyRepo.record({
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
    if (needsGrant(balanceAfterBet, () => pendingStake(ctx.db, userId))) {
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
    if (source !== undefined) ctx.db.insert(chinchiroReplays).values({ source_id: source, game_id: game.id }).run();
    const hit = !!jackpot?.payout;
    round.lines.push(...updateEvents(room, now, event, player?.hand, state.losses, round.awakened, round.revived, hit, Math.random));
    round.lines.push(...playRaid(ctx.db, room, channelId, userId, today, now, round.damage, hit, Math.random));
    saveState(ctx.db, roomKey, room);
    saveState(ctx.db, userKey, state);
    // 結果の演出待ちに届いた再送も、精算と同時に記録して除外する。
    if (eventId) events.mark(eventId);
    return {
      insufficient: false,
      gameId: game.id,
      round,
      dealer,
      player,
      outcome: result.outcome,
      multiplier: result.multiplier,
      delta,
      balanceAfterBet: granted ? balanceAfterBet : balanceRepo.get(userId),
      granted,
      omikuji,
      blessingLeft,
      jackpot,
    };
  }, { behavior: "immediate" });

  if (typeof settlement === "string") return settlement ? { text: settlement } : undefined;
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
  if (settlement.round.stars === 4) lines.push("子: 倍返しで逆転");
  else if (settlement.player) {
    lines.push(`子: ${formatTurn(settlement.player)}`);
  } else {
    lines.push(`子: (親の${settlement.dealer.hand.label}で決着)`);
  }
  if (jackpot) {
    lines.push(
      jackpot.payout > 0
        ? `神の賽: ${diceEmoji(jackpot.rolls)} 賽銭箱が開いた！ +${fmt(jackpot.payout)}`
        : `神の賽: ${diceEmoji(jackpot.rolls)} 賽銭箱は開かなかった`,
    );
  }
  const balanceText = `軍資金 ${fmt(settlement.balanceAfterBet)}`;
  if (settlement.outcome === "win") {
    const blessing = settlement.round.double ? " 天運で2倍" : "";
    lines.push(`子の勝ち :tada: ${settlement.multiplier}倍付け${blessing} +${fmt(settlement.delta)} / ${balanceText}`);
  } else if (settlement.outcome === "lose") {
    lines.push(`親の勝ち ${settlement.multiplier}倍付け -${fmt(-settlement.delta)} / ${balanceText}`);
  } else {
    lines.push(`引き分け / ${balanceText}`);
  }

  lines.push(...settlement.round.lines);
  await showResult(ctx, channelId, lines, settlement.gameId, bet, settlement.round, !!jackpot?.payout);

  if (jackpot && jackpot.payout > 0) {
    await ctx.client.chat.postMessage({
      channel: channelId,
      text: `:shinto_shrine: <@${userId}> が賽銭箱を開けました！ ${fmt(jackpot.payout)} を受け取りました(賽銭箱の残り ${fmt(jackpot.poolAfter)})`,
      username: SHRINE_USERNAME,
      icon_emoji: SHRINE_ICON_EMOJI,
    } as never);
  }

  if (settlement.granted) await postGrant(ctx.client, channelId);
}

export const REPLAY = "chinchiro_replay";

async function showResult(ctx: MethodContext, channel: string, lines: string[], game: number, bet: number,
  round: ReturnType<typeof playRound>, jackpot: boolean) {
  const chat = ctx.client.chat;
  const author = { channel, username: HOUSE_USERNAME, icon_emoji: HOUSE_ICON_EMOJI };
  const text = lines.join("\n");
  // 討伐結果が長くなる場合も Block Kit の section 上限に収める。
  const sections: string[] = [];
  for (const line of lines) {
    const last = sections.length - 1;
    if (last < 0 || sections[last].length + line.length >= 2900) sections.push(line);
    else sections[last] += "\n" + line;
  }
  const blocks = [
    ...sections.map(value => ({ type: "section", text: { type: "mrkdwn", text: value } })),
    { type: "actions", elements: [{ type: "button", action_id: REPLAY,
      text: { type: "plain_text", text: "同じ金額でもう一回（" + fmt(bet) + "）" }, value: String(game) }] },
  ];
  if ((round.stars || round.awakened) && chat.update) {
    const delay = jackpot ? 1600 : round.hidden || round.stars === 5 ? 1200 : round.stars ? 950 : 600;
    const preview = [lines[0], "親: " + formatTurn(round.dealer), round.stars ? "⚡ 待った！！！" : "🔥 賽に変化が…"].join("\n");
    try {
      const started = Date.now();
      const posted = await chat.postMessage({ ...author, text: preview });
      if (posted.ts) {
        await new Promise(resolve => setTimeout(resolve, Math.max(0, started + delay - Date.now())));
        await chat.update({ channel, ts: posted.ts, text, blocks });
        return;
      }
    } catch (error) {
      console.error("Chinchiro reveal failed", error);
    }
  }
  await chat.postMessage({ ...author, text, blocks });
}

function describe(o: Omikuji, blessingLeft = 0): string {
  const blessing = blessingLeft > 0 ? `\n天運 あと${blessingLeft}回` : "";
  return `${omikujiLabel(o)}\n${o.description}${blessing}\n覚醒条件：${goal(o.id)}`;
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
