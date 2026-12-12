import type { WebClient } from "@slack/web-api";
import { BlackjackGameRepository, type DrizzleDB } from "@slackbot/db";
import { GRANT_AMOUNT } from "@slackbot/shared";
import type { MethodResult } from "../method.js";

/**
 * 賭場の共通処理: 金額の書式と、帝愛ファイナンス(軍資金が $0 になった人への貸付・返済の窓口)。
 * 各ゲームはここを使い、名義・貸付額・判定を個別に持たない。
 */

/** 帝愛ファイナンスの名義。貸付と返済のメッセージの差出人。 */
const TEIAI_USERNAME = "帝愛ファイナンス株式会社";
const TEIAI_ICON_EMOJI = ":teiai_group:";

/** 救済貸付額($0 になったユーザーに貸し付ける額。値は shared のルール定数)。各ゲームはここから import する。 */
export { GRANT_AMOUNT };

/** 金額の表示(例: $1,234)。 */
export function fmt(n: number): string {
  return `$${n.toLocaleString("en-US")}`;
}

/**
 * ほかの賭場に保留中の賭け金(いまはブラックジャックの進行中の卓だけ)。
 * 保留分は決着すれば戻りうるので、軍資金が尽きたかの判定に含める。
 */
export function pendingStake(db: DrizzleDB, userId: string): number {
  return new BlackjackGameRepository(db).findPlaying(userId)?.total_bet ?? 0;
}

/**
 * 精算後の残高で、帝愛ファイナンスの貸付が発生するか。
 * 手持ちが $0 でも、ほかの賭場に保留中の賭け金があれば貸さない。
 * 保留額は $0 のときだけ要るので、関数で渡して必要なときにだけ引く。
 */
export function needsGrant(balanceAfter: number, pending: () => number): boolean {
  return balanceAfter === 0 && pending() === 0;
}

/** 帝愛ファイナンス名義の返信。 */
export function teiaiReply(text: string): MethodResult {
  return { text, username: TEIAI_USERNAME, iconEmoji: TEIAI_ICON_EMOJI };
}

/** 貸付が発生したことをチャンネルに知らせる。 */
export async function postGrant(client: WebClient, channel: string): Promise<void> {
  await client.chat.postMessage({
    channel,
    text: `${TEIAI_USERNAME} から軍資金の貸付がされました。 金:${fmt(GRANT_AMOUNT)}`,
    username: TEIAI_USERNAME,
    icon_emoji: TEIAI_ICON_EMOJI,
  } as never);
}
