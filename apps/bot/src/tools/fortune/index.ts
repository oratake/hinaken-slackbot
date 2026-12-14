import { FortuneResultRepository, UserProfileRepository } from "@slackbot/db";
import type { BotMethod, MethodContext, MethodResult } from "../../method.js";
import { chooseDirection, type Direction } from "./direction.js";
import { buildUserMessage, SYSTEM_PROMPT, type PreviousFortune } from "./prompt.js";
import { addDays, jstDate, splitDate } from "./seed.js";
import { composeTemplate } from "./template.js";
import { FORTUNE_KINDS, tell, type FortuneFacts, type FortuneKindInfo } from "./tellers.js";
import type { FortuneWriter } from "./writer.js";

/** 占いの返信の差出人(キャラクター名とアイコン)。アイコンは Slack のカスタム絵文字。 */
const FORTUNE_USERNAME = "占いの館";
const FORTUNE_ICON_EMOJI = ":mesugaki:";

const FORTUNE_RE = /^占い(?:\s*[:：]\s*([\s\S]*))?$/;
const BIRTHDAY_RE = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/;
const NAME_MAX_LENGTH = 20;

const USAGE = [
  "占ってほしいなら、こう送りな？♡",
  "• `占い: おみくじ`",
  "• `占い: タロット`",
  "• `占い: 星座`（誕生日の登録がいるよ）",
  "• `占い: 数秘術`（誕生日の登録がいるよ）",
  "• `占い: 名前`（名前の登録がいるよ）",
  "登録はこう：",
  "• `占い: 誕生日 2000-01-01`",
  "• `占い: 名前 たろう`",
  "結果は日付が変わるまで同じだからね。何回引いても無駄だよ♡",
].join("\n");

const NEED_BIRTHDAY = [
  "え〜？誕生日も教えてくれないのに占ってほしいの？ずうずうし〜♡",
  "`占い: 誕生日 2000-01-01` みたいに送ってから出直してきなよ。それくらいはできるよね？",
].join("\n");

const NEED_NAME = [
  "え〜？名前も教えてくれないのに名前占いしてほしいの？ずうずうし〜♡",
  "`占い: 名前 たろう` みたいに送ってから出直してきなよ。それくらいはできるよね？",
].join("\n");

/** fortune_results.facts に保存している JSON の形。 */
type StoredFacts = FortuneFacts & { direction?: Direction };

export type FortuneCommand =
  | { type: "usage" }
  | { type: "registerBirthday"; value: string }
  | { type: "registerName"; value: string }
  | { type: "fortune"; info: FortuneKindInfo };

/** 「占い」で始まるメッセージを解釈する。占いのコマンドでなければ null。 */
export function parseFortuneCommand(text: string): FortuneCommand | null {
  const m = FORTUNE_RE.exec(text.trim());
  if (!m) return null;
  const arg = (m[1] ?? "").trim();
  if (!arg) return { type: "usage" };

  const [head, ...rest] = arg.split(/\s+/);
  const value = rest.join(" ").trim();
  if (head === "誕生日") return value ? { type: "registerBirthday", value } : { type: "usage" };
  if (head === "名前" && value) return { type: "registerName", value };

  const info = FORTUNE_KINDS.find((k) => k.aliases.includes(arg));
  return info ? { type: "fortune", info } : { type: "usage" };
}

/** 誕生日の文字列を YYYY-MM-DD にそろえる。正しくない日付なら null。 */
export function normalizeBirthday(input: string, today: string): string | null {
  const m = BIRTHDAY_RE.exec(input.trim());
  if (!m) return null;
  const [y, mo, d] = [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  const normalized = date.toISOString().slice(0, 10);
  if (y < 1900 || normalized > today) return null;
  return normalized;
}

/** 名前占いの名前として使える文字列か。 */
export function normalizeFortuneName(input: string): string | null {
  const name = input.trim();
  if (!name || [...name].length > NAME_MAX_LENGTH) return null;
  // Slack のメンションやリンクになる記号、改行は受け付けない。
  if (/[<>\n\r`*]/.test(name)) return null;
  return name;
}

const ZWSP = "​";

/**
 * Slack の *太字* は、* の外側が空白か記号でないと効かない(「*大吉*〜」「*たろう*さん」は * がそのまま出る)。
 * * の外側にゼロ幅スペースを挟んで、日本語に続けても太字になるようにする。
 * Claude が Markdown の **太字** で書いてきたときは *太字* に直す。何度かけても結果は同じ。
 */
export function fixSlackBold(text: string): string {
  return text
    .replace(/\*\*([^*\n]+?)\*\*/g, "*$1*")
    .replace(/​?\*([^*\s][^*\n]*?)\*​?/g, `${ZWSP}*$1*${ZWSP}`);
}

function reply(text: string): MethodResult {
  return { text: fixSlackBold(text), username: FORTUNE_USERNAME, iconEmoji: FORTUNE_ICON_EMOJI };
}

export interface FortuneMethodDeps {
  /** Claude で文章を書く。null ならテンプレートだけで返す。 */
  writer: FortuneWriter | null;
  /** テスト用に現在時刻を差し替える。 */
  now?: () => Date;
}

export function createFortuneMethod(deps: FortuneMethodDeps): BotMethod {
  const now = deps.now ?? (() => new Date());

  async function writeText(
    facts: FortuneFacts,
    direction: Direction,
    date: string,
    previous: PreviousFortune | undefined,
    seed: string
  ) {
    if (deps.writer) {
      const body = await deps.writer.write(SYSTEM_PROMPT, buildUserMessage(facts, direction, date, previous));
      if (body) {
        const text = facts.headerLine ? `${facts.headerLine}\n${body}` : body;
        return { text, source: "ai" as const };
      }
    }
    return { text: composeTemplate(facts, seed), source: "template" as const };
  }

  return {
    id: "fortune",

    match(text: string): boolean {
      return parseFortuneCommand(text) !== null;
    },

    async execute(text: string, ctx: MethodContext): Promise<MethodResult> {
      const command = parseFortuneCommand(text);
      if (!command || command.type === "usage") return reply(USAGE);

      const userId = ctx.event.user;
      if (!userId) return reply("ユーザーを特定できませんでした。");

      const today = jstDate(now());
      const profiles = new UserProfileRepository(ctx.db);

      if (command.type === "registerBirthday") {
        const birthday = normalizeBirthday(command.value, today);
        if (!birthday) {
          return reply("その誕生日、ほんとに合ってる？`占い: 誕生日 2000-01-01` の形で送りな♡");
        }
        profiles.setBirthday(userId, birthday);
        return reply(`誕生日は *${birthday}* ね。覚えといてあげる♡\n\`占い: 星座\` と \`占い: 数秘術\` が使えるようになったよ。`);
      }

      if (command.type === "registerName") {
        const name = normalizeFortuneName(command.value);
        if (!name) {
          return reply(`名前は${NAME_MAX_LENGTH}文字までで、記号（< > * \` ）は使えないよ。ちゃんと読んだ？♡`);
        }
        profiles.setFortuneName(userId, name);
        return reply(`*${name}* ね。覚えといてあげる♡\n\`占い: 名前\` で占ってあげるよ。`);
      }

      const { info } = command;
      const profile = profiles.get(userId);
      if (info.requires === "birthday" && !profile?.birthday) return reply(NEED_BIRTHDAY);
      if (info.requires === "name" && !profile?.fortune_name) return reply(NEED_NAME);

      // その日のうちは保存済みの結果を返す(Claude も呼ばない)。
      const results = new FortuneResultRepository(ctx.db);
      const saved = results.get(userId, today, info.kind);
      if (saved) return reply(saved.text);

      const facts = tell(info.kind, {
        userId,
        date: today,
        birthday: profile?.birthday,
        fortuneName: profile?.fortune_name,
      });

      const prevRow = results.get(userId, addDays(today, -1), info.kind);
      const prevFacts = prevRow ? (JSON.parse(prevRow.facts) as StoredFacts) : undefined;
      const previous: PreviousFortune | undefined = prevRow
        ? { date: prevRow.date, summary: prevFacts?.summary ?? "", text: prevRow.text }
        : undefined;

      // 今日ほかの占いで使った場面・締め・口癖と、昨日の同じ占いの締めは避ける。
      const used = { scenes: new Set<string>(), closings: new Set<string>(), expressions: new Map<string, number>() };
      for (const row of results.listByUserAndDate(userId, today)) {
        const d = (JSON.parse(row.facts) as StoredFacts).direction;
        if (d) {
          used.scenes.add(d.scene);
          used.closings.add(d.closing);
          d.expressions.forEach((e) => used.expressions.set(e, (used.expressions.get(e) ?? 0) + 1));
        }
      }
      if (prevFacts?.direction) used.closings.add(prevFacts.direction.closing);
      const seed = `${userId}:${today}:${info.kind}`;
      const direction = chooseDirection(seed, splitDate(today)[1], used);

      const { text: body, source } = await writeText(facts, direction, today, previous, seed);
      const stored = results.saveOrGet({
        user_id: userId,
        date: today,
        kind: info.kind,
        facts: { ...facts, direction },
        text: body,
        source,
      });
      return reply(stored.text);
    },
  };
}
