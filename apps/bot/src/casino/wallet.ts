import { DebtRepository, UserBalanceRepository, type DrizzleDB } from "@slackbot/db";
import type { BotMethod, MethodContext, MethodResult } from "../method.js";
import { fmt, teiaiReply } from "./bank.js";

/**
 * 「軍資金」。賭場ごとの旧コマンド「丁半: 軍資金」「チンチロ(リン): 軍資金」「BJ / ブラックジャック: 軍資金」も互換として受ける。
 */
const WALLET_RE = /^(?:(?:丁半|チンチロ(?:リン)?|ブラックジャック|BJ)[:：]\s*)?軍資金$/i;

/**
 * 懐具合の 1 行: 軍資金・帝愛への借金・長者番付の順位。
 * 軍資金と順位は管理画面の長者番付と同じく、ブラックジャックの卓に保留中の賭け金を含める(#22)。
 */
export function formatWallet(db: DrizzleDB, userId: string): string {
  const { rank, total, balance, pending } = new UserBalanceRepository(db).standing(userId);
  const held = pending > 0 ? `(うち BJ の卓に ${fmt(pending)})` : "";
  const debt = new DebtRepository(db).outstanding(userId);
  const place = rank === null ? "長者番付 未参加" : `長者番付 ${rank}位(${total}人中)`;

  return [`軍資金 ${fmt(balance)}${held}`, debt > 0 ? `帝愛への借金 ${fmt(debt)}` : "借金なし", place].join(" / ");
}

export const walletMethod: BotMethod = {
  id: "wallet",

  match(text: string): boolean {
    return WALLET_RE.test(text.trim());
  },

  async execute(_text: string, ctx: MethodContext): Promise<MethodResult> {
    const userId = ctx.event.user;
    if (!userId) return { text: "ユーザーを特定できませんでした。" };
    return teiaiReply(formatWallet(ctx.db, userId));
  },
};
