/**
 * 開発用のデモデータ投入スクリプト(`pnpm db:seed`)。
 *
 * 架空のデモユーザー(UDEMO…)に、過去 60 日ぶん丁半・チンチロ・ブラックジャックを遊ばせる。
 * 勝負は本物の chohanMethod / chinchiroMethod / blackjackMethod(とボタン操作の処理)を
 * そのまま実行するので、
 * 軍資金の精算・帝愛ファイナンスの貸付・履歴の書き方は本番と同じになる。
 * 何人かは勝負の後に repayMethod で借金を返す(完済する人と、返済中の人を作る)。
 *
 * データを守るための約束:
 * - NODE_ENV=production では何もせずに終了する(Docker の bot / admin は production で動く)
 * - 読み書きするのは user_id が UDEMO で始まる行だけ。実在のユーザーの行には触れない
 * - デモの行がすでにあれば、何もしない(二重に入れない)
 * - `--reset` を付けたときだけ、デモの行を消してから入れ直す
 */
import type { WebClient } from "@slack/web-api";
import {
  BlackjackGameRepository,
  DAY_MS,
  DebtRepository,
  UserBalanceRepository,
  closeDb,
  getDb,
  jstDate,
  jstStartOfDay,
  type DrizzleDB,
} from "@slackbot/db";
import {
  DEMO_CHANNEL_PREFIX,
  DEMO_USERS,
  DEMO_USER_PREFIX,
  MIN_BALANCE_AFTER_REPAY,
  type DemoUser,
} from "@slackbot/shared";
import { sql } from "drizzle-orm";
import { config } from "../config.js";
import type { MethodContext } from "../method.js";
import { handValue, legalActions } from "../casino/games/blackjack/engine.js";
import { blackjackMethod, handleBlackjackAction, toState } from "../casino/games/blackjack/index.js";
import { ACTION_PREFIX, encodeButtonValue } from "../casino/games/blackjack/view.js";
import { chinchiroMethod } from "../casino/games/chinchiro.js";
import { chohanMethod } from "../casino/games/chohan.js";
import { repayMethod } from "../casino/repay.js";

const DAYS = 60;
const DEMO_CHANNEL_ID = `${DEMO_CHANNEL_PREFIX}001`;
const DEMO_LIKE = `${DEMO_USER_PREFIX}%`;
/** デモの行を読み書きするテーブル(すべて user_id 列を持つ) */
const TABLES = ["bet_history", "chinchiro_history", "chinchiro_rewards", "blackjack_games", "debt_repayments", "user_balances"] as const;
/** ブラックジャックを選ぶ確率(残りはデモユーザーごとの割合でチンチロと丁半に分ける) */
const BLACKJACK_RATE = 0.25;
/**
 * 帝愛ファイナンスに返済するデモユーザー。
 * full は手元に余裕があるときに一括で完済し(完済した人)、partial はときどき $1 ずつ返す(返済中の人)。
 */
const REPAYERS: Readonly<Record<string, "full" | "partial">> = {
  UDEMO003: "full",
  UDEMO004: "full",
  UDEMO001: "partial",
  UDEMO007: "partial",
};
/** full の人が完済した後も手元に残したい軍資金 */
const FULL_REPAY_CUSHION = 10;
/** partial の人が、勝負の後に返済する確率 */
const PARTIAL_REPAY_RATE = 0.3;

/** Slack には送らない。メソッドが呼ぶ chat.* を空振りさせる */
const silentClient = {
  chat: {
    postMessage: async () => ({ ok: true, ts: "0" }),
    update: async () => ({ ok: true }),
    postEphemeral: async () => ({ ok: true }),
    getPermalink: async () => ({ ok: true }),
  },
} as unknown as WebClient;

function countDemoRows(db: DrizzleDB): number {
  let total = 0;
  for (const table of TABLES) {
    const row = db.get<{ n: number }>(sql`SELECT count(*) AS n FROM ${sql.identifier(table)} WHERE user_id LIKE ${DEMO_LIKE}`);
    total += row?.n ?? 0;
  }
  return total;
}

function deleteDemoRows(db: DrizzleDB): void {
  db.transaction((tx) => {
    tx.run(sql`DELETE FROM chinchiro_state WHERE key LIKE ${"player:" + DEMO_LIKE} OR key = ${"room:" + DEMO_CHANNEL_ID}`);
    tx.run(sql`DELETE FROM chinchiro_replays WHERE source_id IN (SELECT id FROM chinchiro_history WHERE user_id LIKE ${DEMO_LIKE})`);
    for (const table of TABLES) {
      tx.run(sql`DELETE FROM ${sql.identifier(table)} WHERE user_id LIKE ${DEMO_LIKE}`);
    }
  });
}

/** 平均 mean 回になるように、その日の回数を決める(整数部 + 小数部の確率で 1 回足す) */
function playsToday(mean: number): number {
  // 日によって波を付ける(0.3〜1.7 倍)
  const m = mean * (0.3 + Math.random() * 1.4);
  return Math.floor(m) + (Math.random() < m % 1 ? 1 : 0);
}

/** 日本時間で days 日前の、10 時〜翌 1 時のどこかの時刻 */
function randomTimeOn(daysAgo: number, now: Date): Date {
  const jstMidnight = jstStartOfDay(jstDate(now)).getTime();
  const start = jstMidnight - daysAgo * DAY_MS + 10 * 60 * 60 * 1000;
  return new Date(start + Math.random() * 15 * 60 * 60 * 1000);
}

function betFor(user: DemoUser, balance: number): number {
  const ratio = user.betRatio * (0.5 + Math.random());
  return Math.min(balance, Math.max(1, Math.round(balance * ratio)));
}

/**
 * 進行中の卓を、単純な戦略で決着まで進める。
 * 8 と A のペアはスプリット、初手の 10・11 はダブル、それ以外は 17 未満でヒット。
 * スプリット・ダブルは、軍資金が足りて押せるときだけ選ぶ。
 */
async function playBlackjack(db: DrizzleDB, user: DemoUser): Promise<void> {
  const gameRepo = new BlackjackGameRepository(db);
  const balanceRepo = new UserBalanceRepository(db);
  for (let step = 0; step < 30; step++) {
    const row = gameRepo.findPlaying(user.id);
    if (!row) return;
    const state = toState(row);
    const allowed = legalActions(state, balanceRepo.get(user.id));
    const cards = state.hands[state.activeHand].cards;
    const { total } = handValue(cards);
    const pair = cards.length === 2 && cards[0].rank === cards[1].rank && (cards[0].rank === "8" || cards[0].rank === "A");
    let action = total < 17 ? "hit" : "stand";
    if (pair && allowed.includes("split")) action = "split";
    else if ((total === 10 || total === 11) && allowed.includes("double")) action = "double";

    await handleBlackjackAction(
      {
        actionId: `${ACTION_PREFIX}${action}`,
        value: encodeButtonValue(row.id, row.seq),
        userId: user.id,
        channelId: DEMO_CHANNEL_ID,
      },
      silentClient,
      db,
    );
  }
  throw new Error(`ブラックジャックの卓 ${user.id} が決着しませんでした`);
}

/** 返済するデモユーザーなら、勝負の後に本物の repayMethod で返済する */
async function maybeRepay(db: DrizzleDB, user: DemoUser, ctx: MethodContext): Promise<void> {
  const style = REPAYERS[user.id];
  if (!style) return;
  if (style === "partial" && Math.random() >= PARTIAL_REPAY_RATE) return;
  const debt = new DebtRepository(db).outstanding(user.id);
  if (debt < 1) return;
  const balance = new UserBalanceRepository(db).get(user.id);
  if (style === "full") {
    if (balance - debt < FULL_REPAY_CUSHION) return;
    await repayMethod.execute(`返済: $${debt}`, ctx);
  } else {
    // 返済後も MIN_BALANCE_AFTER_REPAY は手元に残す
    if (balance <= MIN_BALANCE_AFTER_REPAY) return;
    await repayMethod.execute("返済: $1", ctx);
  }
}

interface ScheduledPlay {
  user: DemoUser;
  at: Date;
}

/** 全員分の勝負の予定を、古い順に並べて作る(今より後の時刻は作らない) */
function schedule(now: Date): ScheduledPlay[] {
  const plays: ScheduledPlay[] = [];
  for (let daysAgo = DAYS - 1; daysAgo >= 0; daysAgo--) {
    for (const user of DEMO_USERS) {
      for (let i = playsToday(user.playsPerDay); i > 0; i--) {
        const at = randomTimeOn(daysAgo, now);
        if (at < now) plays.push({ user, at });
      }
    }
  }
  return plays.sort((a, b) => a.at.getTime() - b.at.getTime());
}

async function seed(db: DrizzleDB): Promise<number> {
  const startedAt = new Date();
  const ctxFor = (user: DemoUser): MethodContext => ({
    event: { type: "message", user: user.id, channel: DEMO_CHANNEL_ID },
    client: silentClient,
    db,
  });

  const plays = schedule(startedAt);
  const balanceRepo = new UserBalanceRepository(db);
  for (const { user, at } of plays) {
    const bet = betFor(user, balanceRepo.get(user.id));
    if (Math.random() < BLACKJACK_RATE) {
      await blackjackMethod.execute(`ブラックジャック: $${bet}`, ctxFor(user));
      await playBlackjack(db, user);
    } else {
      const text =
        Math.random() < user.chinchiroRate
          ? `チンチロ: $${bet}`
          : `丁半: ${Math.random() < 0.5 ? "丁" : "半"} $${bet}`;
      const method = text.startsWith("チンチロ") ? chinchiroMethod : chohanMethod;
      await method.execute(text, ctxFor(user));
    }
    await maybeRepay(db, user, ctxFor(user));

    // いま書かれた行(作成時刻が投入開始より後)を、予定の時刻に付け替える
    const iso = at.toISOString();
    // 返済は勝負の 1 分後(投入開始の時刻は超えない)
    const repaidIso = new Date(Math.min(at.getTime() + 60 * 1000, startedAt.getTime() - 1)).toISOString();
    db.transaction((tx) => {
      tx.run(
        sql`UPDATE debt_repayments SET created_at = ${repaidIso}
             WHERE user_id = ${user.id} AND created_at >= ${startedAt.toISOString()}`,
      );
      for (const table of ["bet_history", "chinchiro_history"] as const) {
        tx.run(
          sql`UPDATE ${sql.identifier(table)} SET created_at = ${iso}
               WHERE user_id = ${user.id} AND created_at >= ${startedAt.toISOString()}`,
        );
      }
      tx.run(
        sql`UPDATE blackjack_games SET created_at = ${iso}, updated_at = ${iso}
             WHERE user_id = ${user.id} AND created_at >= ${startedAt.toISOString()}`,
      );
    });
  }
  return plays.length;
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    console.error("NODE_ENV=production では、デモデータを投入しません。");
    process.exitCode = 1;
    return;
  }

  // 既定値(./slackbot.sqlite)に頼ると、カレントディレクトリに空の DB を作ってしまうため
  if (!process.env.DB_PATH) {
    console.error("DB_PATH が設定されていません。リポジトリ直下の .env に絶対パスで設定してください。");
    process.exitCode = 1;
    return;
  }

  const reset = process.argv.includes("--reset");
  const db = getDb(config.dbPath);
  try {
    const existing = countDemoRows(db);
    if (existing > 0 && !reset) {
      console.log(`デモデータはすでに入っています(${existing} 行)。入れ直すときは --reset を付けてください。`);
      return;
    }
    if (reset && existing > 0) {
      deleteDemoRows(db);
      console.log(`デモユーザー(${DEMO_USER_PREFIX}…)の行を ${existing} 行削除しました。`);
    }

    const count = await seed(db);
    console.log(`デモユーザー ${DEMO_USERS.length} 人に、過去 ${DAYS} 日ぶん ${count} 回の勝負を入れました(${config.dbPath})。`);
  } finally {
    closeDb();
  }
}

await main();
