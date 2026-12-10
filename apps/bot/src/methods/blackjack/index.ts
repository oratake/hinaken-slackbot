import type { WebClient } from "@slack/web-api";
import {
  UserBalanceRepository,
  BlackjackGameRepository,
  parseStoredTable,
  type BlackjackGameRow,
  type DrizzleDB,
  type StoredCard,
  type StoredHand,
} from "@slackbot/db";
import type { BotMethod, MethodContext, MethodResult } from "../base.js";
import {
  applyAction,
  createShoe,
  legalActions,
  settle,
  startGame,
  type Action,
  type Card,
  type GameState,
  type HandStatus,
  type PlayerHand,
  type Rank,
  type Suit,
} from "./engine.js";
import { ACTION_PREFIX, decodeButtonValue, fmt, renderTable, type TableView } from "./view.js";

const BET_RE = /^(?:ブラックジャック|BJ)[:：]\s*\$\s*(\d+)\s*$/i;
const BALANCE_RE = /^(?:ブラックジャック|BJ)[:：]\s*軍資金\s*$/i;

/** 卓を開く胴元(通常返信の差出人)。 */
const HOUSE_USERNAME = "地下カジノ";
const HOUSE_ICON_EMOJI = ":black_joker:";

/** 軍資金が $0 になったユーザーへの救済貸付を行う団体(丁半・チンチロと共通)。 */
const TEIAI_USERNAME = "帝愛ファイナンス株式会社";
const TEIAI_ICON_EMOJI = ":teiai_group:";
const GRANT_AMOUNT = 1;

const ACTIONS: readonly Action[] = ["hit", "stand", "double", "split"];
const RANKS: readonly Rank[] = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const SUITS: readonly Suit[] = ["S", "H", "D", "C"];
const HAND_STATUSES: readonly HandStatus[] = ["playing", "stood", "bust", "blackjack"];

// ---- DB の盤面 ⇔ エンジンの状態 ----

function toCard(c: StoredCard): Card {
  const rank = RANKS.find((r) => r === c.rank);
  const suit = SUITS.find((s) => s === c.suit);
  if (!rank || !suit) throw new Error(`不正なカード: ${JSON.stringify(c)}`);
  return { rank, suit };
}

function toHand(h: StoredHand): PlayerHand {
  const status = HAND_STATUSES.find((s) => s === h.status);
  if (!status) throw new Error(`不正なハンド状態: ${h.status}`);
  return { ...h, cards: h.cards.map(toCard), status };
}

function toState(row: BlackjackGameRow): GameState {
  const table = parseStoredTable(row);
  return {
    shoe: table.shoe.map(toCard),
    dealer: table.dealer.map(toCard),
    hands: table.hands.map(toHand),
    activeHand: table.activeHand,
    phase: row.status === "playing" ? "player" : "finished",
  };
}

function toTable(state: GameState) {
  return { shoe: state.shoe, dealer: state.dealer, hands: state.hands, activeHand: state.activeHand };
}

// ---- 精算 ----

interface Finished {
  view: TableView;
  granted: boolean;
}

/**
 * 決着した卓を精算して保存する(トランザクション内で呼ぶ)。
 * 保留していた賭け金は開始時・追加時に差し引き済みなので、ここでは払戻額を足すだけ。
 */
function finishGame(
  db: DrizzleDB,
  row: { id: number; user_id: string },
  state: GameState,
  seq: number,
  balanceBeforePayout: number
): Finished {
  const { results, totalBet, totalPayout } = settle(state);
  const balanceAfter = balanceBeforePayout + totalPayout;
  const granted = balanceAfter === 0;
  new BlackjackGameRepository(db).update(row.id, {
    table: toTable(state),
    total_bet: totalBet,
    seq,
    settlement: { payout: totalPayout, delta: totalPayout - totalBet, balance_after: balanceAfter, granted },
  });
  new UserBalanceRepository(db).set(row.user_id, granted ? GRANT_AMOUNT : balanceAfter);
  return {
    view: {
      gameId: row.id,
      seq,
      userId: row.user_id,
      state,
      actions: [],
      result: { results, totalBet, totalPayout, balanceAfter },
    },
    granted,
  };
}

async function postGrant(client: WebClient, channel: string): Promise<void> {
  await client.chat.postMessage({
    channel,
    text: `${TEIAI_USERNAME} から軍資金の貸付がされました。 金:${fmt(GRANT_AMOUNT)}`,
    username: TEIAI_USERNAME,
    icon_emoji: TEIAI_ICON_EMOJI,
  } as never);
}

function houseReply(text: string): MethodResult {
  return { text, username: HOUSE_USERNAME, iconEmoji: HOUSE_ICON_EMOJI };
}

// ---- 開始 ----

type StartResult =
  | { kind: "insufficient"; balance: number }
  | { kind: "playing"; row: BlackjackGameRow }
  | { kind: "started"; gameId: number; view: TableView; finished: boolean; granted: boolean };

export const blackjackMethod: BotMethod = {
  id: "blackjack",
  label: "ブラックジャック",

  match(text: string): boolean {
    const t = text.trim();
    return BET_RE.test(t) || BALANCE_RE.test(t);
  },

  async execute(text: string, ctx: MethodContext): Promise<MethodResult | void> {
    const t = text.trim();
    const userId = ctx.event.user;
    const channelId = ctx.event.channel;
    if (!userId || !channelId) return { text: "ユーザーを特定できませんでした。" };

    if (BALANCE_RE.test(t)) {
      return houseReply(`軍資金: ${fmt(new UserBalanceRepository(ctx.db).get(userId))}`);
    }

    const m = BET_RE.exec(t);
    if (!m) return { text: "不正な入力です。" };
    const bet = parseInt(m[1], 10);
    if (bet < 1) return houseReply("賭け金は$1以上で入力してください。");

    const balanceRepo = new UserBalanceRepository(ctx.db);
    const gameRepo = new BlackjackGameRepository(ctx.db);

    const started = ctx.db.transaction((): StartResult => {
      const playing = gameRepo.findPlaying(userId);
      if (playing) return { kind: "playing", row: playing };

      const balance = balanceRepo.get(userId);
      if (bet > balance) return { kind: "insufficient", balance };

      // 賭け金は開始時に差し引いて保留する。
      const remaining = balance - bet;
      balanceRepo.set(userId, remaining);
      const state = startGame(bet, createShoe(Math.random));
      const row = gameRepo.create({ user_id: userId, channel_id: channelId, total_bet: bet, table: toTable(state) });

      // ピークでのディーラー BJ / プレイヤーのナチュラル BJ は配った時点で決着する。
      if (state.phase === "finished") {
        const { view, granted } = finishGame(ctx.db, row, state, row.seq, remaining);
        return { kind: "started", gameId: row.id, view, finished: true, granted };
      }
      const view: TableView = {
        gameId: row.id,
        seq: row.seq,
        userId,
        state,
        actions: legalActions(state, remaining),
      };
      return { kind: "started", gameId: row.id, view, finished: false, granted: false };
    });

    if (started.kind === "insufficient") {
      return houseReply(`軍資金が不足しています(現在 ${fmt(started.balance)})。`);
    }
    if (started.kind === "playing") {
      return houseReply(await playingMessage(ctx.client, started.row));
    }

    const { text: fallback, blocks } = renderTable(started.view);
    let posted: { ts?: string };
    try {
      posted = (await ctx.client.chat.postMessage({
        channel: channelId,
        text: fallback,
        blocks,
        username: HOUSE_USERNAME,
        icon_emoji: HOUSE_ICON_EMOJI,
      } as never)) as { ts?: string };
    } catch (err) {
      // 卓を出せなかったら、進行中の卓は取り消して保留金を返す(遊べない卓に金を残さない)。
      if (!started.finished) cancelGame(ctx.db, started.gameId, userId);
      throw err;
    }
    if (posted.ts) gameRepo.setMessageTs(started.gameId, posted.ts);
    if (started.granted) await postGrant(ctx.client, channelId);
  },
};

function cancelGame(db: DrizzleDB, gameId: number, userId: string): void {
  db.transaction(() => {
    const gameRepo = new BlackjackGameRepository(db);
    const row = gameRepo.get(gameId);
    if (!row || row.status !== "playing") return;
    const balanceRepo = new UserBalanceRepository(db);
    balanceRepo.set(userId, balanceRepo.get(userId) + row.total_bet);
    gameRepo.delete(gameId);
  });
}

async function playingMessage(client: WebClient, row: BlackjackGameRow): Promise<string> {
  const base = "進行中の卓があります。決着してから新しい卓を開いてください。";
  if (!row.message_ts) return base;
  try {
    const res = (await client.chat.getPermalink({ channel: row.channel_id, message_ts: row.message_ts })) as {
      permalink?: string;
    };
    return res.permalink ? `${base}\n${res.permalink}` : base;
  } catch {
    return base;
  }
}

// ---- ボタン操作 ----

export interface BlackjackActionInput {
  /** ボタンの action_id(例: "blackjack:hit")。 */
  actionId: string;
  /** ボタンの value("<gameId>:<seq>")。 */
  value: string;
  /** ボタンを押したユーザー。 */
  userId: string;
  /** ボタンが押されたチャンネル。 */
  channelId: string;
}

type ActionResult =
  | { kind: "ignored" }
  | { kind: "notOwner" }
  | { kind: "updated"; row: BlackjackGameRow; view: TableView; granted: boolean };

/**
 * 卓のボタンが押されたときの処理。
 * 管理画面でメソッドやチャンネルが無効化されていても、進行中の卓は最後まで遊べるようにする
 * (保留した賭け金を宙に浮かせないため)。
 */
export async function handleBlackjackAction(input: BlackjackActionInput, client: WebClient, db: DrizzleDB): Promise<void> {
  const action = ACTIONS.find((a) => `${ACTION_PREFIX}${a}` === input.actionId);
  const decoded = decodeButtonValue(input.value);
  if (!action || !decoded) return;

  const result = db.transaction((): ActionResult => {
    const gameRepo = new BlackjackGameRepository(db);
    const balanceRepo = new UserBalanceRepository(db);
    const row = gameRepo.get(decoded.gameId);
    if (!row) return { kind: "ignored" };
    if (row.user_id !== input.userId) return { kind: "notOwner" };
    // 決着済みの卓・古いボタン・二重押しは何もしない。
    if (row.status !== "playing" || row.seq !== decoded.seq) return { kind: "ignored" };

    const state = toState(row);
    const balance = balanceRepo.get(row.user_id);
    if (!legalActions(state, balance).includes(action)) return { kind: "ignored" };

    // ダブル・スプリットは、手番のハンドと同額を追加で保留する。
    const extra = action === "double" || action === "split" ? state.hands[state.activeHand].bet : 0;
    const remaining = balance - extra;
    balanceRepo.set(row.user_id, remaining);
    const next = applyAction(state, action);
    const seq = row.seq + 1;

    if (next.phase === "finished") {
      const { view, granted } = finishGame(db, row, next, seq, remaining);
      return { kind: "updated", row, view, granted };
    }
    gameRepo.update(row.id, { table: toTable(next), total_bet: row.total_bet + extra, seq });
    return {
      kind: "updated",
      row,
      view: { gameId: row.id, seq, userId: row.user_id, state: next, actions: legalActions(next, remaining) },
      granted: false,
    };
  });

  if (result.kind === "ignored") return;
  if (result.kind === "notOwner") {
    await client.chat.postEphemeral({
      channel: input.channelId,
      user: input.userId,
      text: "あなたの卓ではありません。`ブラックジャック: $10` で自分の卓を開いてください。",
    });
    return;
  }

  const { text, blocks } = renderTable(result.view);
  await client.chat.update({ channel: result.row.channel_id, ts: result.row.message_ts, text, blocks } as never);
  if (result.granted) await postGrant(client, result.row.channel_id);
}
