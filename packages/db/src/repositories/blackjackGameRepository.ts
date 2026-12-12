import { and, asc, eq, sql } from "drizzle-orm";
import type { DrizzleDB } from "../types.js";
import { blackjackGames, type BlackjackGameRow } from "../schema.js";

/** DB に保存するカード。値の検証は読み出す側(bot のエンジン)で行う。 */
export interface StoredCard {
  rank: string;
  suit: string;
}

export interface StoredHand {
  cards: StoredCard[];
  bet: number;
  doubled: boolean;
  splitAces: boolean;
  fromSplit: boolean;
  status: string;
}

/** 卓の盤面(山札・ディーラー・プレイヤーの各ハンド・手番)。 */
export interface StoredTable {
  shoe: StoredCard[];
  dealer: StoredCard[];
  hands: StoredHand[];
  activeHand: number;
}

export type BlackjackStatus = "playing" | "finished";

export interface BlackjackSettlement {
  payout: number;
  delta: number;
  balance_after: number;
  granted: boolean;
}

/** 卓が賭け金を保留していた期間。closed_at が null なら進行中。 */
export interface StakeWindow {
  opened_at: string;
  closed_at: string | null;
  /** 保留した賭け金の総額(ダブル・スプリットの追加分を含む、最終の値)。 */
  stake: number;
}

export class BlackjackGameRepository {
  constructor(private db: DrizzleDB) {}

  /** 進行中の卓を作る。1 人 1 卓のため、進行中の卓があると一意制約違反で失敗する。 */
  create(entry: { user_id: string; channel_id: string; total_bet: number; table: StoredTable }): BlackjackGameRow {
    const now = new Date().toISOString();
    return this.db
      .insert(blackjackGames)
      .values({
        user_id: entry.user_id,
        channel_id: entry.channel_id,
        status: "playing",
        ...serializeTable(entry.table),
        total_bet: entry.total_bet,
        created_at: now,
        updated_at: now,
      })
      .returning()
      .get();
  }

  get(id: number): BlackjackGameRow | undefined {
    return this.db.select().from(blackjackGames).where(eq(blackjackGames.id, id)).get();
  }

  findPlaying(userId: string): BlackjackGameRow | undefined {
    return this.db
      .select()
      .from(blackjackGames)
      .where(and(eq(blackjackGames.user_id, userId), eq(blackjackGames.status, "playing")))
      .get();
  }

  /** ユーザーの卓が賭け金を保留していた期間(古い順)。 */
  stakeWindows(userId: string): StakeWindow[] {
    return this.db
      .select({
        opened_at: blackjackGames.created_at,
        closed_at: sql<string | null>`CASE WHEN ${blackjackGames.status} = 'playing' THEN NULL ELSE ${blackjackGames.updated_at} END`,
        stake: blackjackGames.total_bet,
      })
      .from(blackjackGames)
      .where(eq(blackjackGames.user_id, userId))
      .orderBy(asc(blackjackGames.created_at))
      .all();
  }

  setMessageTs(id: number, messageTs: string): void {
    this.db.update(blackjackGames).set({ message_ts: messageTs }).where(eq(blackjackGames.id, id)).run();
  }

  /** 1 手進めた盤面を保存し、操作番号を 1 つ進める。決着時は settlement を渡す(山札は空にする)。 */
  update(
    id: number,
    entry: { table: StoredTable; total_bet: number; seq: number; settlement?: BlackjackSettlement }
  ): void {
    const { settlement } = entry;
    const table = settlement ? { ...entry.table, shoe: [] } : entry.table;
    this.db
      .update(blackjackGames)
      .set({
        ...serializeTable(table),
        total_bet: entry.total_bet,
        seq: entry.seq,
        status: settlement ? "finished" : "playing",
        ...(settlement && {
          payout: settlement.payout,
          delta: settlement.delta,
          balance_after: settlement.balance_after,
          granted: settlement.granted,
        }),
        updated_at: new Date().toISOString(),
      })
      .where(eq(blackjackGames.id, id))
      .run();
  }

  /** 卓メッセージの投稿に失敗したときに、作りかけの卓を取り消す。 */
  delete(id: number): void {
    this.db.delete(blackjackGames).where(eq(blackjackGames.id, id)).run();
  }
}

/** 行から盤面を取り出す。 */
export function parseStoredTable(row: BlackjackGameRow): StoredTable {
  return {
    shoe: JSON.parse(row.shoe) as StoredCard[],
    dealer: JSON.parse(row.dealer_cards) as StoredCard[],
    hands: JSON.parse(row.hands) as StoredHand[],
    activeHand: row.active_hand,
  };
}

function serializeTable(table: StoredTable) {
  return {
    shoe: JSON.stringify(table.shoe),
    dealer_cards: JSON.stringify(table.dealer),
    hands: JSON.stringify(table.hands),
    active_hand: table.activeHand,
  };
}
