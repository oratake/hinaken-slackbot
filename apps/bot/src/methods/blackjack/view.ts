import type { Action, Card, GameState, HandOutcome, HandResult, PlayerHand } from "./engine.js";
import { handValue, isBlackjack } from "./engine.js";

/** ボタンの action_id の接頭辞。Bolt の `app.action` はこれで振り分ける。 */
export const ACTION_PREFIX = "blackjack:";

const SUIT_SYMBOL: Record<Card["suit"], string> = { S: "♠", H: "♥", D: "♦", C: "♣" };
const HIDDEN_CARD = "🂠";

const ACTION_LABEL: Record<Action, string> = {
  hit: "ヒット",
  stand: "スタンド",
  double: "ダブル",
  split: "スプリット",
};

const OUTCOME_LABEL: Record<HandOutcome, string> = {
  blackjack: "ブラックジャック :tada:",
  win: "勝ち",
  push: "引き分け",
  lose: "負け",
};

export function fmt(n: number): string {
  return `$${n.toLocaleString("en-US")}`;
}

function signed(n: number): string {
  return n >= 0 ? `+${fmt(n)}` : `-${fmt(-n)}`;
}

function cardText(card: Card): string {
  return `${card.rank}${SUIT_SYMBOL[card.suit]}`;
}

function cardsText(cards: Card[]): string {
  return cards.map(cardText).join(" ");
}

function totalText(cards: Card[]): string {
  if (isBlackjack(cards)) return "BJ";
  const { total, soft } = handValue(cards);
  return soft && total < 21 ? `ソフト${total}` : `${total}`;
}

function dealerLine(state: GameState): string {
  if (state.phase === "player") {
    return `ディーラー: ${cardText(state.dealer[0])} ${HIDDEN_CARD}`;
  }
  return `ディーラー: ${cardsText(state.dealer)} 【${totalText(state.dealer)}】`;
}

function handLine(state: GameState, hand: PlayerHand, index: number, result?: HandResult): string {
  const active = state.phase === "player" && index === state.activeHand;
  const marker = active ? "▶ " : "";
  const name = state.hands.length > 1 ? `ハンド${index + 1}` : "あなた";
  const total = hand.status === "bust" ? `${handValue(hand.cards).total} バースト` : totalText(hand.cards);
  const tags = [hand.doubled ? "ダブル" : "", fmt(hand.bet)].filter(Boolean).join(" ");
  const outcome = result ? ` → ${OUTCOME_LABEL[result.outcome]}` : "";
  return `${marker}${name} (${tags}): ${cardsText(hand.cards)} 【${total}】${outcome}`;
}

export interface TableView {
  gameId: number;
  seq: number;
  userId: string;
  state: GameState;
  /** 押せる手(残高込みで判定済み)。決着後は空。 */
  actions: Action[];
  /** 決着時のみ。 */
  result?: {
    results: HandResult[];
    totalBet: number;
    totalPayout: number;
    /** 精算後(貸付前)の残高。 */
    balanceAfter: number;
  };
}

/** Slack の Block Kit ブロック(chat.postMessage / chat.update にそのまま渡す)。 */
export type Block = Record<string, unknown>;

/** ボタンの value。古いボタン・二重押しを弾くため操作番号を埋め込む。 */
export function encodeButtonValue(gameId: number, seq: number): string {
  return `${gameId}:${seq}`;
}

export function decodeButtonValue(value: string): { gameId: number; seq: number } | null {
  const m = /^(\d+):(\d+)$/.exec(value);
  if (!m) return null;
  return { gameId: Number(m[1]), seq: Number(m[2]) };
}

/** 卓の状態を Slack のメッセージ(フォールバック文 + Block Kit)にする。 */
export function renderTable(view: TableView): { text: string; blocks: Block[] } {
  const { state, result } = view;
  const totalBet = result?.totalBet ?? state.hands.reduce((sum, h) => sum + h.bet, 0);
  const lines = [
    `<@${view.userId}> 賭け金 ${fmt(totalBet)}`,
    dealerLine(state),
    ...state.hands.map((hand, i) => handLine(state, hand, i, result?.results[i])),
  ];

  if (result) {
    const delta = result.totalPayout - result.totalBet;
    lines.push(`収支 ${signed(delta)} / 軍資金 ${fmt(result.balanceAfter)}`);
  }

  const text = lines.join("\n");
  const blocks: Block[] = [{ type: "section", text: { type: "mrkdwn", text } }];

  if (view.actions.length > 0) {
    const activeBet = state.hands[state.activeHand].bet;
    blocks.push({
      type: "actions",
      elements: view.actions.map((action) => ({
        type: "button",
        action_id: `${ACTION_PREFIX}${action}`,
        text: {
          type: "plain_text",
          text: action === "double" || action === "split" ? `${ACTION_LABEL[action]} (+${fmt(activeBet)})` : ACTION_LABEL[action],
        },
        value: encodeButtonValue(view.gameId, view.seq),
        ...(action === "hit" && { style: "primary" }),
      })),
    });
  }

  return { text, blocks };
}
