import { UserBalanceRepository, BetHistoryRepository } from "@slackbot/db";
import type { BotMethod, MethodContext, MethodResult } from "./base.js";

const BET_RE = /^丁半[:：]\s*(半|丁)\s*\$\s*(\d+)\s*$/;
const BALANCE_RE = /^丁半[:：]\s*軍資金\s*$/;

/** 丁半競技結果を配信する団体(通常返信の差出人)。 */
const FED_USERNAME = "公益財団法人 丁半競技連盟";
const FED_ICON_EMOJI = ":atarime:";

/** 軍資金が $0 になったユーザーへの救済貸付を行う団体(貸付メッセージの差出人)。 */
const TEIAI_USERNAME = "帝愛ファイナンス株式会社";
const TEIAI_ICON_EMOJI = ":teiai_group:";

/** 救済貸付額($0 になったユーザーに $1 が下賜される)。 */
const GRANT_AMOUNT = 1;

function rollDie(): number {
  return Math.floor(Math.random() * 6) + 1;
}

function fmt(n: number): string {
  return `$${n.toLocaleString("en-US")}`;
}

function dieEmoji(n: number): string {
  return `:dice-${n}:`;
}

/** 合計値から丁半の判別文言を返す(偶数=丁 / 奇数=半)。 */
function parityLabel(sum: number): string {
  return sum % 2 === 0 ? "偶数のため 丁" : "奇数のため 半";
}

type Settlement =
  | { insufficient: true; balance: number }
  | {
      insufficient: false;
      won: boolean;
      die1: number;
      die2: number;
      sum: number;
      /** 賭け金の精算後(貸付前)の残高。 */
      balanceAfterBet: number;
      /** $0 到達時の救済貸付が発生したか。 */
      granted: boolean;
    };

export const chohanMethod: BotMethod = {
  id: "chohan",
  label: "丁半博打",
  usage: [
    { command: "丁半: 丁 $100", description: "丁か半に賭ける" },
    { command: "丁半: 軍資金", description: "自分の軍資金を見る" },
  ],

  match(text: string): boolean {
    const t = text.trim();
    return BET_RE.test(t) || BALANCE_RE.test(t);
  },

  async execute(text: string, ctx: MethodContext): Promise<MethodResult | void> {
    const t = text.trim();
    const userId = ctx.event.user;
    const channelId = ctx.event.channel;

    // 軍資金照会: 「丁半: 軍資金」
    if (BALANCE_RE.test(t)) {
      if (!userId) return { text: "ユーザーを特定できませんでした。" };
      const balance = new UserBalanceRepository(ctx.db).get(userId);
      return { text: `軍資金: ${fmt(balance)}`, username: FED_USERNAME, iconEmoji: FED_ICON_EMOJI };
    }

    const m = BET_RE.exec(t);
    if (!m) return { text: "不正な入力です。" };
    if (!userId || !channelId) return { text: "ユーザーを特定できませんでした。" };

    const pick = m[1] === "丁" ? "cho" : "han";
    const bet = parseInt(m[2], 10);
    if (bet < 1) return { text: "賭け金は$1以上で入力してください。" };

    const balanceRepo = new UserBalanceRepository(ctx.db);
    const historyRepo = new BetHistoryRepository(ctx.db);

    // 精算はトランザクション内でアトミックに完結させる
    // (残高参照 → 勝敗判定 → 加減算 → $0 検知時の救済貸付 → 履歴記録)。
    const settlement = ctx.db.transaction((): Settlement => {
      const balance = balanceRepo.get(userId);
      if (bet > balance) return { insufficient: true, balance };

      const die1 = rollDie();
      const die2 = rollDie();
      const sum = die1 + die2;
      const won = pick === "cho" ? sum % 2 === 0 : sum % 2 === 1;
      const balanceAfterBet = won ? balance + bet : balance - bet;

      historyRepo.record({
        user_id: userId,
        channel_id: channelId,
        bet,
        pick,
        die1,
        die2,
        sum,
        outcome: won ? "win" : "lose",
        balance_after: balanceAfterBet,
      });

      let finalBalance = balanceAfterBet;
      let granted = false;
      if (balanceAfterBet === 0) {
        // 救済措置: 帝愛ファイナンス株式会社から $1 の貸付。
        finalBalance = balanceAfterBet + GRANT_AMOUNT;
        granted = true;
        historyRepo.record({
          user_id: userId,
          channel_id: channelId,
          bet: 0,
          pick,
          die1: 0,
          die2: 0,
          sum: 0,
          outcome: "grant",
          balance_after: finalBalance,
        });
      }

      balanceRepo.set(userId, finalBalance);
      return { insufficient: false, won, die1, die2, sum, balanceAfterBet, granted };
    });

    if (settlement.insufficient) {
      return {
        text: `軍資金が不足しています(現在 ${fmt(settlement.balance)})。`,
        username: FED_USERNAME,
        iconEmoji: FED_ICON_EMOJI,
      };
    }

    // 試合結果を丁半競技連盟名義で配信する。
    // 貸付メッセージは結果の後に別の差出人で送るため、
    // ディスパッチャーの返却ではなく直接 postMessage する。
    const lines = [
      `出目: ${dieEmoji(settlement.die1)} ${dieEmoji(settlement.die2)}`,
      `合計: ${settlement.sum} [${parityLabel(settlement.sum)}]`,
    ];
    if (settlement.won) {
      lines.push(
        `的中 :tada: ${fmt(bet)} -> 払戻 ${fmt(bet * 2)} / 軍資金 ${fmt(settlement.balanceAfterBet)}`
      );
    } else {
      lines.push(`失中 / 軍資金 ${fmt(settlement.balanceAfterBet)}`);
    }
    lines.push("[確定] 丁半投票券は捨てずにお持ちください。");

    await ctx.client.chat.postMessage({
      channel: channelId,
      text: lines.join("\n"),
      username: FED_USERNAME,
      icon_emoji: FED_ICON_EMOJI,
    } as never);

    if (settlement.granted) {
      await ctx.client.chat.postMessage({
        channel: channelId,
        text: `${TEIAI_USERNAME} から軍資金の貸付がされました。 金:${fmt(GRANT_AMOUNT)}`,
        username: TEIAI_USERNAME,
        icon_emoji: TEIAI_ICON_EMOJI,
      } as never);
    }
  },
};