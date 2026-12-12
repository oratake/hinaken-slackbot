import { DebtRepository, UserBalanceRepository } from "@slackbot/db";
import type { BotMethod, MethodContext, MethodResult } from "./base.js";

const REPAY_RE = /^返済[:：]\s*\$\s*(\d+)\s*$/;

/** 貸付と同じ名義で返済を受け付ける。 */
const TEIAI_USERNAME = "帝愛ファイナンス株式会社";
const TEIAI_ICON_EMOJI = ":teiai_group:";

/** 返済後も手元に残す軍資金。$0 では賭けられず、貸付も勝負の後にしか出ないため。 */
export const MIN_BALANCE_AFTER = 1;

function fmt(n: number): string {
  return `$${n.toLocaleString("en-US")}`;
}

function reply(text: string): MethodResult {
  return { text, username: TEIAI_USERNAME, iconEmoji: TEIAI_ICON_EMOJI };
}

export const repayMethod: BotMethod = {
  id: "repay",
  label: "返済",
  usage: [{ command: "返済: $10", description: "帝愛ファイナンスに借金を返す" }],

  match(text: string): boolean {
    return REPAY_RE.test(text.trim());
  },

  async execute(text: string, ctx: MethodContext): Promise<MethodResult> {
    const m = REPAY_RE.exec(text.trim());
    if (!m) return { text: "不正な入力です。" };
    const userId = ctx.event.user;
    const channelId = ctx.event.channel;
    if (!userId || !channelId) return { text: "ユーザーを特定できませんでした。" };

    const amount = parseInt(m[1], 10);
    if (amount < 1) return reply("返済額は$1以上で入力してください。");

    const balanceRepo = new UserBalanceRepository(ctx.db);
    const debtRepo = new DebtRepository(ctx.db);

    // 判定と精算はトランザクション内で完結させる(借金・残高の参照 → 減算 → 記録)。
    // ブラックジャックの卓の進行中は賭け金が残高から差し引かれているので、保留分は返済に回らない。
    return ctx.db.transaction((): MethodResult => {
      const debt = debtRepo.outstanding(userId);
      if (debt <= 0) return reply("借金はありません。");
      if (amount > debt) return reply(`借金は ${fmt(debt)} です。それ以下の額を指定してください。`);

      const balance = balanceRepo.get(userId);
      // ここに来るのは amount <= debt のときなので、上限は debt ではなく手元の額で決まる
      const max = balance - MIN_BALANCE_AFTER;
      if (amount > max) {
        return reply(
          max > 0
            ? `返済後も軍資金を ${fmt(MIN_BALANCE_AFTER)} 以上残してください(いま返済できるのは最大 ${fmt(max)})。`
            : `返済後も軍資金を ${fmt(MIN_BALANCE_AFTER)} 以上残してください(いまの軍資金 ${fmt(balance)} では返済できません)。`
        );
      }

      const balanceAfter = balance - amount;
      const debtAfter = debt - amount;
      balanceRepo.set(userId, balanceAfter);
      debtRepo.record({
        user_id: userId,
        channel_id: channelId,
        amount,
        balance_after: balanceAfter,
        debt_after: debtAfter,
      });
      const text = `返済を受け付けました。 金:${fmt(amount)} / 残りの借金 ${fmt(debtAfter)} / 軍資金 ${fmt(balanceAfter)}`;
      return reply(debtAfter === 0 ? `${text}\n完済です。` : text);
    });
  },
};
