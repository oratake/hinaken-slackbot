import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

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

export type AllowedChannelRow = typeof allowedChannels.$inferSelect;
export type BotMethodRow = typeof botMethods.$inferSelect;
export type AppSettingRow = typeof appSettings.$inferSelect;
export type ProcessedEventRow = typeof processedEvents.$inferSelect;
export type UserBalanceRow = typeof userBalances.$inferSelect;
export type BetHistoryRow = typeof betHistory.$inferSelect;
