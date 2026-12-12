import { DebtRepository, DEFAULT_BALANCE, UserBalanceRepository, type DrizzleDB } from "@slackbot/db";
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
  const ranking = new UserBalanceRepository(db).listAll();
  const index = ranking.findIndex((r) => r.user_id === userId);
  const me = index === -1 ? undefined : ranking[index];

  const balance = me ? fmt(me.balance) : fmt(DEFAULT_BALANCE);
  const pending = me && me.pending > 0 ? `(うち BJ の卓に ${fmt(me.pending)})` : "";
  const debt = new DebtRepository(db).outstanding(userId);
  const rank = me ? `長者番付 ${index + 1}位(${ranking.length}人中)` : "長者番付 未参加";

  return [`軍資金 ${balance}${pending}`, debt > 0 ? `帝愛への借金 ${fmt(debt)}` : "借金なし", rank].join(" / ");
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
