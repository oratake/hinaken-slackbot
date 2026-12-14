import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, primaryKey, uniqueIndex, index } from "drizzle-orm/sqlite-core";

export const chinchiroState = sqliteTable("chinchiro_state", {
  key: text("key").primaryKey(),
  state: text("state", { mode: "json" }).notNull(),
});

export const chinchiroRewards = sqliteTable("chinchiro_rewards", {
  user_id: text("user_id").notNull(),
  date: text("date").notNull(),
  channel_id: text("channel_id").notNull(),
  amount: integer("amount").notNull(),
  boxes: text("boxes").notNull(),
  balance_after: integer("balance_after").notNull(),
}, (t) => [primaryKey({ columns: [t.user_id, t.date] })]);

export const chinchiroReplays = sqliteTable("chinchiro_replays", {
  source_id: integer("source_id").primaryKey(),
  game_id: integer("game_id").notNull(),
});

export const allowedChannels = sqliteTable("allowed_channels", {
  channel_id: text("channel_id").primaryKey(),
  channel_name: text("channel_name").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
});

export const botMethods = sqliteTable("bot_methods", {
  method_id: text("method_id").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
});

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const processedEvents = sqliteTable("processed_events", {
  event_id: text("event_id").primaryKey(),
  processed_at: text("processed_at").notNull(),
});

export const userBalances = sqliteTable("user_balances", {
  user_id: text("user_id").primaryKey(),
  balance: integer("balance").notNull(),
});

export const betHistory = sqliteTable("bet_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  user_id: text("user_id").notNull(),
  channel_id: text("channel_id").notNull(),
  bet: integer("bet").notNull(),
  pick: text("pick").notNull(),
  die1: integer("die1").notNull(),
  die2: integer("die2").notNull(),
  sum: integer("sum").notNull(),
  outcome: text("outcome").notNull(),
  balance_after: integer("balance_after").notNull(),
  created_at: text("created_at").notNull(),
});

export const chinchiroHistory = sqliteTable("chinchiro_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  user_id: text("user_id").notNull(),
  channel_id: text("channel_id").notNull(),
  bet: integer("bet").notNull(),
  /** 親(Bot)の各投の出目。JSON 配列 (例: [[1,2,4],[3,3,5]])。 */
  dealer_rolls: text("dealer_rolls").notNull(),
  dealer_hand: text("dealer_hand").notNull(),
  /** 子(ユーザー)の各投の出目。親の役で決着した場合は空配列。 */
  player_rolls: text("player_rolls").notNull(),
  player_hand: text("player_hand").notNull(),
  outcome: text("outcome").notNull(),
  /** 子から見た軍資金の増減(勝ち: +, 負け: -, 引き分け/貸付: 0 or +)。 */
  delta: integer("delta").notNull(),
  balance_after: integer("balance_after").notNull(),
  created_at: text("created_at").notNull(),
  /** その回に効いていた「今日の賽」の id。くじを引いていない日と貸付の行は null。 */
  omikuji: text("omikuji"),
  /** 賽銭箱のジャックポットで受け取った額(delta に含む)。当たっていない回は null。 */
  jackpot: integer("jackpot"),
});

/** 占いのためにユーザーが登録するプロフィール(誕生日・名前占い用の名前)。 */
export const userProfiles = sqliteTable("user_profiles", {
  user_id: text("user_id").primaryKey(),
  /** YYYY-MM-DD。未登録なら null。 */
  birthday: text("birthday"),
  /** 名前占いに使う名前。未登録なら null。 */
  fortune_name: text("fortune_name"),
  updated_at: text("updated_at").notNull(),
});

/**
 * 占いの結果。ユーザー × 日付(JST) × 占いの種類で 1 件。
 * その日のうちは保存済みの文章を返すことで「1 日固定」を実現する。
 */
export const fortuneResults = sqliteTable(
  "fortune_results",
  {
    user_id: text("user_id").notNull(),
    /** JST の日付 (YYYY-MM-DD)。 */
    date: text("date").notNull(),
    /** omikuji / tarot / zodiac / numerology / name */
    kind: text("kind").notNull(),
    /** 計算で決めた結果(運勢・カード・★など)。JSON。 */
    facts: text("facts").notNull(),
    /** Slack に返した文章。 */
    text: text("text").notNull(),
    /** "ai" (Claude が生成) / "template" (部品の組み合わせ) */
    source: text("source").notNull(),
    created_at: text("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.user_id, t.date, t.kind] })]
);

/** チンチロの「今日の賽」おみくじ。ユーザーごとに日本時間の 1 日 1 行。 */
export const chinchiroOmikuji = sqliteTable(
  "chinchiro_omikuji",
  {
    user_id: text("user_id").notNull(),
    /** 日本時間の日付 YYYY-MM-DD。 */
    date: text("date").notNull(),
    /** 今の賽の id。 */
    omikuji: text("omikuji").notNull(),
    /** その日に引き直した回数(最初の 1 回は含まない)。 */
    redraws: integer("redraws").notNull(),
    /** その日に最初にくじを引いたときの軍資金。賽銭の割合をかける元の額に使う。 */
    first_balance: integer("first_balance").notNull(),
    /** その日に払った賽銭の合計。 */
    offering_total: integer("offering_total").notNull(),
    /** 超大吉「天運の賽」で、勝ちが 2 倍になる残りの勝負数。 */
    blessing_left: integer("blessing_left").notNull().default(0),
    updated_at: text("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.user_id, t.date] })],
);

/**
 * 賽の神社の賽銭箱(全体で 1 行、id = 1)。
 * 引き直しの賽銭と、子が負けた額の一部が貯まり、ジャックポットで払い出される。
 */
export const chinchiroJackpot = sqliteTable("chinchiro_jackpot", {
  id: integer("id").primaryKey(),
  /** 賽銭箱の額(ドル)。 */
  pool: integer("pool").notNull(),
  /** $1 に満たない積み立ての端数(セント)。 */
  carry_cents: integer("carry_cents").notNull(),
  /** 最後に当てたユーザー・額・日時。まだ誰も当てていなければ null。 */
  last_user_id: text("last_user_id"),
  last_amount: integer("last_amount"),
  last_won_at: text("last_won_at"),
  updated_at: text("updated_at").notNull(),
});

export const blackjackGames = sqliteTable(
  "blackjack_games",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    user_id: text("user_id").notNull(),
    channel_id: text("channel_id").notNull(),
    /** 卓メッセージの ts。投稿前は空文字。 */
    message_ts: text("message_ts").notNull().default(""),
    /** "playing" / "finished"。 */
    status: text("status").notNull(),
    /** 残りの山札。JSON 配列 (例: [{"rank":"A","suit":"S"}])。決着時に空配列にする。 */
    shoe: text("shoe").notNull(),
    /** ディーラーの手札。JSON 配列。[0] が表向き。 */
    dealer_cards: text("dealer_cards").notNull(),
    /** プレイヤーの各ハンド。JSON 配列 ({cards, bet, doubled, splitAces, fromSplit, status})。 */
    hands: text("hands").notNull(),
    active_hand: integer("active_hand").notNull().default(0),
    /** 操作番号。ボタンに埋め込み、古いボタンや二重押しを弾く。 */
    seq: integer("seq").notNull().default(0),
    /** 残高から差し引いて保留している賭け金の合計(ダブル・スプリットの追加分を含む)。 */
    total_bet: integer("total_bet").notNull(),
    /** 決着時の払戻額(賭け金込み)。進行中は null。 */
    payout: integer("payout"),
    /** 決着時の収支(payout - total_bet)。進行中は null。 */
    delta: integer("delta"),
    /** 決着時の残高(貸付前)。進行中は null。 */
    balance_after: integer("balance_after"),
    /** 決着後に $0 となり帝愛ファイナンスの貸付が発生したか。 */
    granted: integer("granted", { mode: "boolean" }).notNull().default(false),
    created_at: text("created_at").notNull(),
    updated_at: text("updated_at").notNull(),
  },
  (t) => [
    // 1 人 1 卓: 進行中の卓はユーザーごとに 1 つまで。
    uniqueIndex("blackjack_games_one_playing_per_user")
      .on(t.user_id)
      .where(sql`${t.status} = 'playing'`),
  ]
);

/** 帝愛ファイナンスへの返済。1 返済 1 行。借入額は各ゲームの貸付記録から集計する。 */
export const debtRepayments = sqliteTable(
  "debt_repayments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    user_id: text("user_id").notNull(),
    channel_id: text("channel_id").notNull(),
    amount: integer("amount").notNull(),
    /** 返済後の軍資金。 */
    balance_after: integer("balance_after").notNull(),
    /** 返済後の借金額。 */
    debt_after: integer("debt_after").notNull(),
    created_at: text("created_at").notNull(),
  },
  (t) => [index("debt_repayments_user").on(t.user_id, t.created_at)]
);

export type AllowedChannelRow = typeof allowedChannels.$inferSelect;
export type BotMethodRow = typeof botMethods.$inferSelect;
export type AppSettingRow = typeof appSettings.$inferSelect;
export type ProcessedEventRow = typeof processedEvents.$inferSelect;
export type UserBalanceRow = typeof userBalances.$inferSelect;
export type BetHistoryRow = typeof betHistory.$inferSelect;
export type ChinchiroHistoryRow = typeof chinchiroHistory.$inferSelect;
export type UserProfileRow = typeof userProfiles.$inferSelect;
export type FortuneResultRow = typeof fortuneResults.$inferSelect;
export type ChinchiroOmikujiRow = typeof chinchiroOmikuji.$inferSelect;
export type ChinchiroJackpotRow = typeof chinchiroJackpot.$inferSelect;
export type BlackjackGameRow = typeof blackjackGames.$inferSelect;
export type DebtRepaymentRow = typeof debtRepayments.$inferSelect;
