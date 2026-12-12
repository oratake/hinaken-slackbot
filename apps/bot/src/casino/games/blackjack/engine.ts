import {
  BLACKJACK_DEALER_STANDS_ON,
  BLACKJACK_DECKS,
  BLACKJACK_MAX_HANDS,
  BLACKJACK_NATURAL_PAYOUT,
} from "@slackbot/shared";

export type Suit = "S" | "H" | "D" | "C";
export type Rank = "A" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "10" | "J" | "Q" | "K";
export interface Card { rank: Rank; suit: Suit }
export type Rng = () => number;
export const DECKS = BLACKJACK_DECKS;
export const MAX_HANDS = BLACKJACK_MAX_HANDS;
export const SUITS: readonly Suit[] = ["S", "H", "D", "C"];
export const RANKS: readonly Rank[] = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

export function createShoe(rng: Rng, decks = DECKS): Card[] {
  if (!Number.isInteger(decks) || decks < 0) throw new Error("Invalid deck count");
  const shoe: Card[] = [];
  for (let deck = 0; deck < decks; deck++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) shoe.push({ rank, suit });
    }
  }
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
  return shoe;
}

export function rankValue(rank: Rank): number {
  if (rank === "A") return 1;
  if (rank === "J" || rank === "Q" || rank === "K") return 10;
  return Number(rank);
}

export function handValue(cards: Card[]): { total: number; soft: boolean } {
  const hardTotal = cards.reduce((sum, card) => sum + rankValue(card.rank), 0);
  const soft = cards.some((card) => card.rank === "A") && hardTotal + 10 <= 21;
  return { total: hardTotal + (soft ? 10 : 0), soft };
}

export function isBlackjack(cards: Card[]): boolean {
  return cards.length === 2 && handValue(cards).total === 21;
}

export type HandStatus = "playing" | "stood" | "bust" | "blackjack";
export interface PlayerHand {
  cards: Card[];
  bet: number;
  doubled: boolean;
  splitAces: boolean;
  fromSplit: boolean;
  status: HandStatus;
}
export type Phase = "player" | "finished";
export interface GameState {
  shoe: Card[];
  dealer: Card[];
  hands: PlayerHand[];
  activeHand: number;
  phase: Phase;
}
export type Action = "hit" | "stand" | "double" | "split";

function copyCards(cards: Card[]): Card[] {
  return cards.map((card) => ({ ...card }));
}

// 以降の操作は入力から複製した山札・状態だけに行う。
function draw(shoe: Card[]): Card {
  const card = shoe.shift();
  if (!card) throw new Error("Shoe exhausted");
  return card;
}

function playingStatus(cards: Card[]): HandStatus {
  const { total } = handValue(cards);
  return total > 21 ? "bust" : total === 21 ? "stood" : "playing";
}

export function startGame(bet: number, shoe: Card[]): GameState {
  const remaining = copyCards(shoe);
  const playerFirst = draw(remaining);
  const dealerFirst = draw(remaining);
  const cards = [playerFirst, draw(remaining)];
  const dealer = [dealerFirst, draw(remaining)];
  const natural = isBlackjack(cards);
  const dealerBlackjack = (dealerFirst.rank === "A" || rankValue(dealerFirst.rank) === 10)
    && isBlackjack(dealer);
  return {
    shoe: remaining,
    dealer,
    hands: [{
      cards,
      bet,
      doubled: false,
      splitAces: false,
      fromSplit: false,
      status: natural ? "blackjack" : dealerBlackjack ? "stood" : "playing",
    }],
    activeHand: 0,
    phase: natural || dealerBlackjack ? "finished" : "player",
  };
}

export function legalActions(state: GameState, availableBalance: number): Action[] {
  if (state.phase !== "player") return [];
  const hand = state.hands[state.activeHand];
  if (!hand || hand.status !== "playing" || handValue(hand.cards).total >= 21) return [];
  const actions: Action[] = ["hit", "stand"];
  if (hand.cards.length === 2 && !hand.splitAces && availableBalance >= hand.bet) {
    actions.push("double");
    if (state.hands.length < MAX_HANDS
      && rankValue(hand.cards[0].rank) === rankValue(hand.cards[1].rank)) {
      actions.push("split");
    }
  }
  return actions;
}

function advance(state: GameState): GameState {
  const next = state.hands.findIndex((hand) => hand.status === "playing");
  if (next !== -1) {
    state.activeHand = next;
    return state;
  }
  if (!state.hands.every((hand) => hand.status === "bust")) {
    // ソフト17でもスタンドする。
    while (handValue(state.dealer).total < BLACKJACK_DEALER_STANDS_ON) state.dealer.push(draw(state.shoe));
  }
  state.phase = "finished";
  return state;
}

export function applyAction(state: GameState, action: Action): GameState {
  if (!legalActions(state, Infinity).includes(action)) throw new Error("Illegal action");
  const next: GameState = {
    ...state,
    shoe: copyCards(state.shoe),
    dealer: copyCards(state.dealer),
    hands: state.hands.map((hand) => ({ ...hand, cards: copyCards(hand.cards) })),
  };
  const hand = next.hands[next.activeHand];
  switch (action) {
    case "hit":
      hand.cards.push(draw(next.shoe));
      hand.status = playingStatus(hand.cards);
      break;
    case "stand":
      hand.status = "stood";
      break;
    case "double":
      hand.bet *= 2;
      hand.doubled = true;
      hand.cards.push(draw(next.shoe));
      hand.status = handValue(hand.cards).total > 21 ? "bust" : "stood";
      break;
    case "split": {
      const splitAces = hand.cards[0].rank === "A";
      const splitHands: PlayerHand[] = hand.cards.map((card) => {
        const cards = [card, draw(next.shoe)];
        return {
          cards,
          bet: hand.bet,
          doubled: false,
          splitAces,
          fromSplit: true,
          status: splitAces ? "stood" : playingStatus(cards),
        };
      });
      next.hands.splice(next.activeHand, 1, ...splitHands);
      break;
    }
  }
  return advance(next);
}

export type HandOutcome = "win" | "lose" | "push" | "blackjack";
export interface HandResult { outcome: HandOutcome; bet: number; payout: number }

export function settle(state: GameState): { results: HandResult[]; totalBet: number; totalPayout: number } {
  if (state.phase !== "finished") throw new Error("Game is not finished");
  const dealerBlackjack = isBlackjack(state.dealer);
  const dealerTotal = handValue(state.dealer).total;
  const results = state.hands.map((hand): HandResult => {
    const natural = hand.status === "blackjack" && !hand.fromSplit;
    let outcome: HandOutcome;
    let payout: number;
    if (dealerBlackjack) {
      outcome = natural ? "push" : "lose";
      payout = natural ? hand.bet : 0;
    } else if (natural) {
      outcome = "blackjack";
      payout = hand.bet + Math.floor(hand.bet * BLACKJACK_NATURAL_PAYOUT);
    } else {
      const total = handValue(hand.cards).total;
      outcome = hand.status === "bust" ? "lose"
        : dealerTotal > 21 || total > dealerTotal ? "win"
        : total === dealerTotal ? "push" : "lose";
      payout = outcome === "win" ? hand.bet * 2 : outcome === "push" ? hand.bet : 0;
    }
    return { outcome, bet: hand.bet, payout };
  });
  return {
    results,
    totalBet: results.reduce((sum, result) => sum + result.bet, 0),
    totalPayout: results.reduce((sum, result) => sum + result.payout, 0),
  };
}
