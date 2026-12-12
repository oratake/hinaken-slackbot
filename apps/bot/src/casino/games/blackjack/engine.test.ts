import { describe, it, expect } from "vitest";
import { BLACKJACK_DECKS as DECKS, BLACKJACK_MAX_HANDS as MAX_HANDS } from "@slackbot/shared";
import {
  createShoe, rankValue, handValue, isBlackjack,
  startGame, legalActions, applyAction, settle,
} from "./engine.js";
import type { Action, Card, GameState, Rank, Rng } from "./engine.js";

function cards(...ranks: Rank[]): Card[] {
  return ranks.map((rank) => ({ rank, suit: "S" }));
}

// 先頭の指定カードだけで進行を制御する。
function shoe(...ranks: Rank[]): Card[] {
  return [...cards(...ranks), ...Array.from({ length: 52 }, (): Card => ({ rank: "2", suit: "H" }))];
}

function seededRng(seed: number): Rng {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 2 ** 32;
  };
}

function freezeState(state: GameState): GameState {
  for (const card of [...state.shoe, ...state.dealer, ...state.hands.flatMap((hand) => hand.cards)]) {
    Object.freeze(card);
  }
  for (const hand of state.hands) {
    Object.freeze(hand.cards);
    Object.freeze(hand);
  }
  Object.freeze(state.shoe);
  Object.freeze(state.dealer);
  Object.freeze(state.hands);
  Object.freeze(state);
  return state;
}

describe("createShoe", () => {
  it("creates six complete decks and repeats a seeded shuffle", () => {
    const first = createShoe(seededRng(42));
    expect(DECKS).toBe(6);
    expect(first).toHaveLength(312);
    expect(first).toEqual(createShoe(seededRng(42)));
    expect(first).not.toEqual(createShoe(seededRng(43)));
    const counts = new Map<string, number>();
    for (const card of first) {
      const key = `${card.rank}${card.suit}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(52);
    expect([...counts.values()]).toEqual(Array(52).fill(6));
  });

  it("uses Fisher-Yates and supports a custom deck count", () => {
    const ordered = createShoe(() => 0.999999, 1);
    const rotated = createShoe(() => 0, 1);
    expect(ordered).toHaveLength(52);
    expect(ordered.slice(0, 3)).toEqual(cards("A", "2", "3"));
    expect(rotated).toEqual([...ordered.slice(1), ordered[0]]);
  });
});

describe("card values", () => {
  it.each<[Rank, number]>([
    ["A", 1], ["2", 2], ["3", 3], ["4", 4], ["5", 5], ["6", 6], ["7", 7],
    ["8", 8], ["9", 9], ["10", 10], ["J", 10], ["Q", 10], ["K", 10],
  ])("rankValue(%s) = %i", (rank, value) => {
    expect(rankValue(rank)).toBe(value);
  });

  it.each<[Rank[], number, boolean]>([
    [[], 0, false], [["10", "7"], 17, false], [["A", "6"], 17, true],
    [["A", "6", "10"], 17, false], [["A", "A"], 12, true],
    [["A", "A", "9"], 21, true], [["A", "A", "10"], 12, false],
    [["A", "A", "A", "8"], 21, true], [["K", "Q", "2"], 22, false],
  ])("handValue(%j) = %i, soft=%s", (ranks, total, soft) => {
    expect(handValue(cards(...ranks))).toEqual({ total, soft });
  });

  it("recognizes only two-card 21 as blackjack", () => {
    expect(isBlackjack(cards("A", "K"))).toBe(true);
    expect(isBlackjack(cards("7", "7", "7"))).toBe(false);
    expect(isBlackjack(cards("10", "10"))).toBe(false);
  });
});

describe("startGame and peek", () => {
  it("deals from the front in player/dealer order without changing the shoe", () => {
    const input = shoe("2", "9", "3", "7", "K");
    const before = structuredClone(input);
    input.forEach(Object.freeze);
    Object.freeze(input);
    const state = startGame(10, input);
    expect(input).toEqual(before);
    expect(state).toEqual({
      shoe: before.slice(4), dealer: cards("9", "7"), activeHand: 0, phase: "player",
      hands: [{ cards: cards("2", "3"), bet: 10, doubled: false, splitAces: false, fromSplit: false, status: "playing" }],
    });
    expect(state.shoe).not.toBe(input);
    expect(state.shoe[0]).not.toBe(input[4]);
  });

  it.each<[Rank, Rank]>([["A", "K"], ["10", "A"], ["J", "A"], ["Q", "A"], ["K", "A"]])(
    "ends immediately for dealer blackjack with %s up", (up, hole) => {
      const state = startGame(10, shoe("9", up, "8", hole, "5"));
      expect(state.phase).toBe("finished");
      expect(state.hands[0].status).toBe("stood");
      expect(state.dealer).toEqual(cards(up, hole));
      expect(state.shoe[0].rank).toBe("5");
      expect(legalActions(state, 100)).toEqual([]);
      expect(settle(state)).toEqual({ results: [{ outcome: "lose", bet: 10, payout: 0 }], totalBet: 10, totalPayout: 0 });
    },
  );

  it.each<[Rank, Rank]>([["A", "K"], ["10", "A"]])("pushes both blackjacks with %s up", (up, hole) => {
    const state = startGame(10, shoe("A", up, "K", hole));
    expect(state.phase).toBe("finished");
    expect(state.hands[0].status).toBe("blackjack");
    expect(settle(state).results).toEqual([{ outcome: "push", bet: 10, payout: 10 }]);
  });

  it("pays natural blackjack with a floored bonus and no dealer draw", () => {
    const state = startGame(3, shoe("A", "6", "K", "5", "10"));
    expect(state.phase).toBe("finished");
    expect(state.hands[0].status).toBe("blackjack");
    expect(state.dealer).toEqual(cards("6", "5"));
    expect(state.shoe[0].rank).toBe("10");
    expect(settle(state)).toEqual({ results: [{ outcome: "blackjack", bet: 3, payout: 7 }], totalBet: 3, totalPayout: 7 });
  });

  it("continues when an ace or ten upcard does not make dealer blackjack", () => {
    for (const up of ["A", "10"] as const) {
      expect(startGame(10, shoe("8", up, "9", "6")).phase).toBe("player");
    }
  });

  it("does not finish on a nine upcard and an ace hole card", () => {
    const state = startGame(10, shoe("10", "9", "7", "A"));
    expect(state.phase).toBe("player");
    expect(state.dealer).toEqual(cards("9", "A"));
    expect(settle(applyAction(state, "stand")).results[0].outcome).toBe("lose");
  });
});

describe("player and dealer actions", () => {
  it("stands on soft 17", () => {
    const state = applyAction(startGame(10, shoe("10", "A", "7", "6", "5")), "stand");
    expect(state.phase).toBe("finished");
    expect(state.dealer).toEqual(cards("A", "6"));
    expect(state.shoe[0].rank).toBe("5");
    expect(settle(state).results).toEqual([{ outcome: "push", bet: 10, payout: 10 }]);
  });

  it("hits soft 16 and stops at soft 17", () => {
    const state = applyAction(startGame(10, shoe("10", "A", "8", "5", "A", "K")), "stand");
    expect(state.dealer).toEqual(cards("A", "5", "A"));
    expect(handValue(state.dealer)).toEqual({ total: 17, soft: true });
    expect(state.shoe[0].rank).toBe("K");
    expect(settle(state).results[0].outcome).toBe("win");
  });

  it("hits to bust and skips dealer play when all hands bust", () => {
    const state = applyAction(startGame(10, shoe("10", "2", "6", "3", "K", "9")), "hit");
    expect(state.hands[0].status).toBe("bust");
    expect(state.phase).toBe("finished");
    expect(state.dealer).toEqual(cards("2", "3"));
    expect(state.shoe[0].rank).toBe("9");
    expect(settle(state).results).toEqual([{ outcome: "lose", bet: 10, payout: 0 }]);
  });

  it("auto-stands on a three-card 21 at normal payout", () => {
    const state = applyAction(startGame(10, shoe("7", "10", "7", "8", "7")), "hit");
    expect(state.hands[0].status).toBe("stood");
    expect(state.phase).toBe("finished");
    expect(settle(state).results).toEqual([{ outcome: "win", bet: 10, payout: 20 }]);
  });

  it("keeps playing below 21 and offers double only for two cards with enough balance", () => {
    const state = startGame(10, shoe("4", "10", "5", "7", "2"));
    expect(legalActions(state, 10)).toEqual(["hit", "stand", "double"]);
    expect(legalActions(state, 9)).toEqual(["hit", "stand"]);
    const next = applyAction(state, "hit");
    expect(next.phase).toBe("player");
    expect(next.hands[0].status).toBe("playing");
    expect(legalActions(next, 100)).toEqual(["hit", "stand"]);
    expect(() => applyAction(next, "double")).toThrow(Error);
  });

  it("doubles the bet, draws exactly one card, then pays on the doubled bet", () => {
    const state = applyAction(startGame(10, shoe("5", "10", "6", "7", "9", "K")), "double");
    expect(state.hands[0]).toMatchObject({ cards: cards("5", "6", "9"), bet: 20, doubled: true, status: "stood" });
    expect(state.phase).toBe("finished");
    expect(state.shoe[0].rank).toBe("K");
    expect(settle(state)).toEqual({ results: [{ outcome: "win", bet: 20, payout: 40 }], totalBet: 20, totalPayout: 40 });
  });

  it("stands after double even below 21", () => {
    const state = applyAction(startGame(10, shoe("2", "10", "3", "7", "2", "K")), "double");
    expect(state.hands[0].status).toBe("stood");
    expect(state.hands[0].cards).toEqual(cards("2", "3", "2"));
    expect(state.shoe[0].rank).toBe("K");
    expect(settle(state).results).toEqual([{ outcome: "lose", bet: 20, payout: 0 }]);
  });

  it("can bust on double", () => {
    const state = applyAction(startGame(10, shoe("10", "2", "8", "3", "K")), "double");
    expect(state.hands[0]).toMatchObject({ status: "bust", bet: 20, doubled: true });
    expect(state.dealer).toEqual(cards("2", "3"));
    expect(settle(state).totalPayout).toBe(0);
  });

  it("draws dealer cards until a hard 17 or bust", () => {
    const state = applyAction(startGame(10, shoe("10", "6", "8", "9", "K")), "stand");
    expect(state.dealer).toEqual(cards("6", "9", "K"));
    expect(settle(state).results).toEqual([{ outcome: "win", bet: 10, payout: 20 }]);
  });
});

describe("split", () => {
  it("deals to each split eight in order and plays both hands before the dealer", () => {
    const initial = startGame(10, shoe("8", "10", "8", "7", "2", "3", "8", "10"));
    expect(legalActions(initial, 10)).toEqual(["hit", "stand", "double", "split"]);
    expect(legalActions(initial, 9)).toEqual(["hit", "stand"]);
    let state = applyAction(initial, "split");
    expect(state.hands.map((hand) => hand.cards)).toEqual([cards("8", "2"), cards("8", "3")]);
    expect(state.hands.every((hand) => hand.fromSplit && hand.bet === 10 && !hand.doubled && !hand.splitAces)).toBe(true);
    expect(state.activeHand).toBe(0);
    state = applyAction(state, "hit");
    state = applyAction(state, "stand");
    expect(state.phase).toBe("player");
    expect(state.activeHand).toBe(1);
    expect(state.dealer).toEqual(cards("10", "7"));
    state = applyAction(state, "hit");
    expect(state.hands.map((hand) => hand.status)).toEqual(["stood", "stood"]);
    expect(state.phase).toBe("finished");
    expect(settle(state)).toEqual({
      results: [{ outcome: "win", bet: 10, payout: 20 }, { outcome: "win", bet: 10, payout: 20 }],
      totalBet: 20, totalPayout: 40,
    });
  });

  it("allows K and Q to split and auto-stands a split two-card 21", () => {
    const initial = startGame(10, shoe("K", "10", "Q", "7", "A", "9"));
    expect(legalActions(initial, 10)).toContain("split");
    const state = applyAction(initial, "split");
    expect(state.hands[0]).toMatchObject({ cards: cards("K", "A"), status: "stood", fromSplit: true });
    expect(state.activeHand).toBe(1);
    expect(settle(applyAction(state, "stand")).results[0]).toEqual({ outcome: "win", bet: 10, payout: 20 });
  });

  it("allows re-splitting up to four hands, then rejects another split", () => {
    let state = startGame(10, shoe("8", "10", "8", "7", "8", "8", "8", "8", "8", "8"));
    for (let count = 2; count <= MAX_HANDS; count++) {
      expect(legalActions(state, 10)).toContain("split");
      state = applyAction(state, "split");
      expect(state.hands).toHaveLength(count);
      expect(state.activeHand).toBe(0);
    }
    expect(MAX_HANDS).toBe(4);
    expect(legalActions(state, 100)).toEqual(["hit", "stand", "double"]);
    expect(() => applyAction(state, "split")).toThrow(Error);
  });

  it("splits aces with one card each, stands both, and pays A+K at 1:1", () => {
    const state = applyAction(startGame(10, shoe("A", "10", "A", "7", "K", "9", "5")), "split");
    expect(state.phase).toBe("finished");
    expect(state.hands).toEqual([
      { cards: cards("A", "K"), bet: 10, doubled: false, splitAces: true, fromSplit: true, status: "stood" },
      { cards: cards("A", "9"), bet: 10, doubled: false, splitAces: true, fromSplit: true, status: "stood" },
    ]);
    expect(state.shoe[0].rank).toBe("5");
    expect(legalActions(state, 100)).toEqual([]);
    expect(settle(state).results).toEqual([
      { outcome: "win", bet: 10, payout: 20 }, { outcome: "win", bet: 10, payout: 20 },
    ]);
  });

  it("forbids re-splitting aces and further actions on split aces", () => {
    const state = applyAction(startGame(10, shoe("A", "10", "A", "7", "A", "A")), "split");
    expect(state.hands.every((hand) => hand.splitAces && hand.status === "stood")).toBe(true);
    expect(legalActions(state, 100)).toEqual([]);
    for (const action of ["hit", "stand", "double", "split"] as const) {
      expect(() => applyAction(state, action)).toThrow(Error);
    }
  });

  it("allows doubling after split", () => {
    let state = applyAction(startGame(10, shoe("8", "10", "8", "7", "3", "2", "10")), "split");
    expect(legalActions(state, 10)).toEqual(["hit", "stand", "double"]);
    state = applyAction(state, "double");
    expect(state.activeHand).toBe(1);
    expect(state.hands[0]).toMatchObject({ fromSplit: true, doubled: true, bet: 20, status: "stood" });
    state = applyAction(state, "stand");
    expect(settle(state)).toEqual({
      results: [{ outcome: "win", bet: 20, payout: 40 }, { outcome: "lose", bet: 10, payout: 0 }],
      totalBet: 30, totalPayout: 40,
    });
  });

  it("skips dealer drawing after both split hands bust", () => {
    let state = applyAction(startGame(10, shoe("8", "2", "8", "3", "9", "9", "K", "K", "5")), "split");
    state = applyAction(state, "hit");
    expect(state.activeHand).toBe(1);
    expect(state.phase).toBe("player");
    state = applyAction(state, "hit");
    expect(state.phase).toBe("finished");
    expect(state.dealer).toEqual(cards("2", "3"));
    expect(state.shoe[0].rank).toBe("5");
    expect(settle(state).totalPayout).toBe(0);
  });

  it("pushes a split two-card 21 against dealer three-card 21", () => {
    let state = applyAction(startGame(10, shoe("K", "6", "Q", "5", "A", "9", "10")), "split");
    state = applyAction(state, "stand");
    expect(state.dealer).toEqual(cards("6", "5", "10"));
    expect(settle(state).results[0]).toEqual({ outcome: "push", bet: 10, payout: 10 });
  });
});

describe("validation and immutability", () => {
  it.each<Action>(["hit", "stand", "double", "split"])("does not mutate input on %s", (action) => {
    const state = freezeState(startGame(10, shoe("8", "9", "8", "8", "2", "3", "10")));
    const before = structuredClone(state);
    const next = applyAction(state, action);
    expect(state).toEqual(before);
    expect(next).not.toBe(state);
    expect(next.shoe).not.toBe(state.shoe);
    expect(next.dealer).not.toBe(state.dealer);
    expect(next.dealer[0]).not.toBe(state.dealer[0]);
    expect(next.hands).not.toBe(state.hands);
    expect(next.hands[0]).not.toBe(state.hands[0]);
    expect(next.hands[0].cards).not.toBe(state.hands[0].cards);
    expect(next.hands[0].cards[0]).not.toBe(state.hands[0].cards[0]);
  });

  it("does not mutate input during value calculation, legal action lookup or settlement", () => {
    const state = freezeState(applyAction(startGame(10, shoe("10", "10", "8", "7")), "stand"));
    const before = structuredClone(state);
    expect(handValue(state.hands[0].cards)).toEqual({ total: 18, soft: false });
    expect(isBlackjack(state.hands[0].cards)).toBe(false);
    expect(legalActions(state, 100)).toEqual([]);
    const first = settle(state);
    const second = settle(state);
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    expect(first.results).not.toBe(second.results);
    expect(state).toEqual(before);
  });

  it("rejects settlement during play", () => {
    expect(() => settle(startGame(10, shoe("8", "9", "7", "8")))).toThrow(Error);
  });

  it("rejects split on unequal values", () => {
    const state = startGame(10, shoe("8", "9", "7", "8"));
    expect(legalActions(state, 100)).not.toContain("split");
    expect(() => applyAction(state, "split")).toThrow(Error);
  });

  it.each<Action>(["hit", "stand", "double", "split"])("rejects %s after the game finishes", (action) => {
    const state = startGame(10, shoe("A", "9", "K", "8"));
    expect(() => applyAction(state, action)).toThrow(Error);
  });

  it("returns no actions for an inactive or completed hand", () => {
    const state = startGame(10, shoe("8", "9", "7", "8"));
    expect(legalActions({ ...state, activeHand: 1 }, 100)).toEqual([]);
    expect(legalActions({ ...state, hands: [{ ...state.hands[0], status: "stood" }] }, 100)).toEqual([]);
  });

  it("throws on shoe exhaustion without mutating the input", () => {
    const state = freezeState(startGame(10, cards("8", "9", "7", "8")));
    const before = structuredClone(state);
    expect(() => applyAction(state, "hit")).toThrow(Error);
    expect(state).toEqual(before);
    expect(() => startGame(10, cards("A"))).toThrow(Error);
  });
});
