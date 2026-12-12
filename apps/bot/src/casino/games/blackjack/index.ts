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
import type { BotMethod, MethodContext, MethodResult } from "../../../method.js";
import { fmt, GRANT_AMOUNT, needsGrant, postGrant } from "../../bank.js";
import {
  applyAction,
  createShoe,
  legalActions,
  RANKS,
  settle,
  startGame,
  SUITS,
  type Action,
  type Card,
  type GameState,
  type HandStatus,
  type PlayerHand,
} from "./engine.js";
import { ACTION_PREFIX, decodeButtonValue, renderTable, type TableView } from "./view.js";

const BET_RE = /^(?:ブラックジャック|BJ)[:：]\s*\$\s*(\d+)\s*$/i;
const BALANCE_RE = /^(?:ブラックジャック|BJ)[:：]\s*軍資金\s*$/i;

/** 卓を開く胴元(通常返信の差出人)。 */
const HOUSE_USERNAME = "地下カジノ";
const HOUSE_ICON_EMOJI = ":black_joker:";

const ACTIONS: readonly Action[] = ["hit", "stand", "double", "split"];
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

/** 保存された卓をエンジンの状態に戻す(デモデータの投入スクリプトからも使う)。 */
export function toState(row: BlackjackGameRow): GameState {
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

/** 進行中の卓の表示。押せるボタンは、残りの軍資金で決まる。 */
function playingView(row: { id: number; user_id: string }, seq: number, state: GameState, balance: number): TableView {
  return { gameId: row.id, seq, userId: row.user_id, state, actions: legalActions(state, balance) };
}

/** 決着した卓の表示。勝敗と払戻は盤面から組み立て直せるので、描き直しにも使う。 */
function finishedView(row: { id: number; user_id: string }, seq: number, state: GameState, balanceAfter: number): TableView {
  const { results, totalBet, totalPayout } = settle(state);
  return {
    gameId: row.id,
    seq,
    userId: row.user_id,
    state,
    actions: [],
    result: { results, totalBet, totalPayout, balanceAfter },
  };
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
  const { totalBet, totalPayout } = settle(state);
  const balanceAfter = balanceBeforePayout + totalPayout;
  // この卓の賭け金は精算済みで、ほかに卓は持てない(1 人 1 卓)ので保留額は 0。
  const granted = needsGrant(balanceAfter, () => 0);
  new BlackjackGameRepository(db).update(row.id, {
    table: toTable(state),
    total_bet: totalBet,
    seq,
    settlement: { payout: totalPayout, delta: totalPayout - totalBet, balance_after: balanceAfter, granted },
  });
  new UserBalanceRepository(db).set(row.user_id, granted ? GRANT_AMOUNT : balanceAfter);
  return { view: finishedView(row, seq, state, balanceAfter), granted };
}

function houseReply(text: string): MethodResult {
  return { text, username: HOUSE_USERNAME, iconEmoji: HOUSE_ICON_EMOJI };
}

// ---- 開始 ----

type StartResult =
  | { kind: "insufficient"; balance: number }
  | { kind: "playing"; row: BlackjackGameRow }
  | { kind: "started"; view: TableView; granted: boolean };

export const blackjackMethod: BotMethod = {
  id: "blackjack",
  category: "casino",
  label: "ブラックジャック",
  usage: [
    { command: "BJ: $100", description: "ディーラーとブラックジャックで勝負する" },
    { command: "BJ: 軍資金", description: "自分の軍資金を見る" },
  ],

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
        return { kind: "started", ...finishGame(ctx.db, row, state, row.seq, remaining) };
      }
      return { kind: "started", view: playingView(row, row.seq, state, remaining), granted: false };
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
      if (!started.view.result) cancelGame(ctx.db, started.view.gameId, userId);
      throw err;
    }
    if (posted.ts) gameRepo.setMessageTs(started.view.gameId, posted.ts);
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
  /** ボタンが付いていたメッセージの ts(卓の ts を保存できていなかったときの描き直し先)。 */
  messageTs?: string;
}

type ActionResult =
  | { kind: "ignored" }
  | { kind: "notOwner" }
  | { kind: "updated"; row: BlackjackGameRow; view: TableView; granted: boolean };

/** 古いボタンが押されたときの結果。卓は変えず、いまの状態(決着済みなら結果)で描き直す。 */
type RefreshResult = { kind: "refresh"; row: BlackjackGameRow; view: TableView };

/**
 * 卓のボタンが押されたときの処理。
 * 管理画面でメソッドやチャンネルが無効化されていても、進行中の卓は最後まで遊べるようにする
 * (保留した賭け金を宙に浮かせないため)。
 */
export async function handleBlackjackAction(input: BlackjackActionInput, client: WebClient, db: DrizzleDB): Promise<void> {
  const action = ACTIONS.find((a) => `${ACTION_PREFIX}${a}` === input.actionId);
  const decoded = decodeButtonValue(input.value);
  if (!action || !decoded) return;

  const result = db.transaction((): ActionResult | RefreshResult => {
    const gameRepo = new BlackjackGameRepository(db);
    const balanceRepo = new UserBalanceRepository(db);
    const row = gameRepo.get(decoded.gameId);
    if (!row) return { kind: "ignored" };
    if (row.user_id !== input.userId) return { kind: "notOwner" };
    // 決着済みの卓は、結果の画面で描き直す。決着時の chat.update が失敗して
    // 盤面とボタンが残っても、押せば結果が見えるようにするため(精算はやり直さない)。
    if (row.status !== "playing") {
      if (row.balance_after === null) return { kind: "ignored" };
      return { kind: "refresh", row, view: finishedView(row, row.seq, toState(row), row.balance_after) };
    }

    const state = toState(row);
    const balance = balanceRepo.get(row.user_id);
    // 古いボタン・二重押しは卓を進めず、いまの状態で描き直す。
    // 前回の chat.update が失敗して古いボタンが残っても、押せば回復できるようにするため。
    if (row.seq !== decoded.seq) return { kind: "refresh", row, view: playingView(row, row.seq, state, balance) };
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
      view: playingView(row, seq, next, remaining),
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

  // message_ts は投稿前の既定値が空文字なので、?? ではなく || で押されたメッセージに切り替える。
  const ts = result.row.message_ts || input.messageTs;
  if (!ts) return;
  const { text, blocks } = renderTable(result.view);
  await client.chat.update({ channel: result.row.channel_id, ts, text, blocks } as never);
  if (result.kind === "updated" && result.granted) await postGrant(client, result.row.channel_id);
}
