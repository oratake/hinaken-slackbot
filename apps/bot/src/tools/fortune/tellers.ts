/**
 * 占いの「結果」(運勢・カード・★・数など)を計算で決める部分。
 * 文章はここでは作らない(Claude かテンプレートが書く)。
 */
import {
  LUCKY_COLORS,
  LUCKY_ITEMS,
  NAME_TYPES,
  NUMEROLOGY_MEANINGS,
  OMIKUJI_RANKS,
  TAROT_CARDS,
  ZODIAC_SIGNS,
  type Tone,
} from "./data.js";
import { createRng, hashString, pick, rollInt, splitDate, weightedPick } from "./seed.js";

export type FortuneKind = "omikuji" | "tarot" | "zodiac" | "numerology" | "name";

export interface FortuneKindInfo {
  kind: FortuneKind;
  label: string;
  /** コマンドで受け付ける呼び方。 */
  aliases: string[];
  /** 占うのに必要な登録情報。 */
  requires: "birthday" | "name" | null;
}

export const FORTUNE_KINDS: readonly FortuneKindInfo[] = [
  { kind: "omikuji", label: "おみくじ", aliases: ["おみくじ", "御神籤", "みくじ"], requires: null },
  { kind: "tarot", label: "タロット", aliases: ["タロット", "タロット占い"], requires: null },
  { kind: "zodiac", label: "星座", aliases: ["星座", "星座占い", "星占い"], requires: "birthday" },
  { kind: "numerology", label: "数秘術", aliases: ["数秘術", "数秘"], requires: "birthday" },
  { kind: "name", label: "名前", aliases: ["名前", "名前占い"], requires: "name" },
];

export interface FortuneInput {
  userId: string;
  /** JST の日付 (YYYY-MM-DD)。 */
  date: string;
  birthday?: string | null;
  fortuneName?: string | null;
}

export interface FortuneFacts {
  kind: FortuneKind;
  label: string;
  /** Claude に渡す「項目: 値」。 */
  details: [string, string][];
  /** 返信の 1 行目にコードで付ける行(星座の★など)。 */
  headerLine?: string;
  /** テンプレート文章の書き出しに使う見出し(Slack の太字込み)。 */
  title: string;
  tone: Tone;
  luckyItem?: string;
  luckyColor?: string;
  /** 前日の結果として次の日に渡す、短い要約。 */
  summary: string;
}

/** 数字の各桁を足す。 */
function digitSum(n: number): number {
  return String(n)
    .split("")
    .reduce((sum, d) => sum + parseInt(d, 10), 0);
}

/** 1 桁になるまで桁を足す。keepMaster のときは 11・22・33 で止める。 */
export function reduceNumber(n: number, keepMaster = false): number {
  let v = n;
  while (v > 9 && !(keepMaster && (v === 11 || v === 22 || v === 33))) {
    v = digitSum(v);
  }
  return v;
}

/** 運命数: 生年月日の数字をすべて足して 1 桁にする(11・22・33 はそのまま)。 */
export function lifePathNumber(birthday: string): number {
  return reduceNumber(digitSum(parseInt(birthday.replace(/-/g, ""), 10)), true);
}

/**
 * 今日の数(パーソナルデイナンバー)。
 * 誕生月日 + 今年 → パーソナルイヤー、+ 今月 → パーソナルマンス、+ 今日 → パーソナルデイ。
 */
export function personalDayNumber(birthday: string, date: string): number {
  const [, bm, bd] = splitDate(birthday);
  const [y, m, d] = splitDate(date);
  const year = reduceNumber(digitSum(bm) + digitSum(bd) + digitSum(y));
  const month = reduceNumber(year + digitSum(m));
  return reduceNumber(month + digitSum(d));
}

export function zodiacSign(birthday: string): string {
  const [, m, d] = splitDate(birthday);
  let sign = "やぎ座";
  for (const z of ZODIAC_SIGNS) {
    const [sm, sd] = z.start;
    if (m > sm || (m === sm && d >= sd)) sign = z.name;
  }
  // 1/1〜1/19 は上のループでどれにも当たらず「やぎ座」のまま。
  return sign;
}

function stars(n: number): string {
  return "★".repeat(n) + "☆".repeat(5 - n);
}

function toneFromStars(n: number): Tone {
  if (n >= 4) return "good";
  if (n === 3) return "mid";
  return "bad";
}

export function tell(kind: FortuneKind, input: FortuneInput): FortuneFacts {
  const rng = createRng(`${input.userId}:${input.date}:${kind}`);

  switch (kind) {
    case "omikuji": {
      const { rank, tone } = weightedPick(rng, OMIKUJI_RANKS);
      const luckyItem = pick(rng, LUCKY_ITEMS);
      return {
        kind,
        label: "おみくじ",
        details: [
          ["運勢", rank],
          ["ラッキーアイテム", luckyItem],
        ],
        title: `*${rank}*`,
        tone,
        luckyItem,
        summary: `運勢: ${rank}`,
      };
    }

    case "tarot": {
      const card = pick(rng, TAROT_CARDS);
      const upright = rng() < 0.6;
      const position = upright ? "正位置" : "逆位置";
      const tone: Tone = upright ? card.uprightTone : card.uprightTone === "bad" ? "mid" : "bad";
      const cardName = `${card.numeral} ${card.name}（${position}）`;
      return {
        kind,
        label: "タロット",
        details: [
          ["カード", cardName],
          ["意味", upright ? card.upright : card.reversed],
        ],
        title: `*${cardName}*`,
        tone,
        summary: `カード: ${cardName}`,
      };
    }

    case "zodiac": {
      const sign = zodiacSign(input.birthday!);
      const [total, love, work, money] = [rollInt(rng, 5), rollInt(rng, 5), rollInt(rng, 5), rollInt(rng, 5)];
      const luckyColor = pick(rng, LUCKY_COLORS);
      return {
        kind,
        label: "星座",
        details: [
          ["星座", sign],
          ["★", `総合${total} 恋愛${love} 仕事${work} 金運${money}`],
          ["ラッキーカラー", luckyColor],
        ],
        headerLine: `*${sign}*　総合 ${stars(total)}　恋愛 ${stars(love)}　仕事 ${stars(work)}　金運 ${stars(money)}`,
        title: `*${sign}*`,
        tone: toneFromStars(total),
        luckyColor,
        summary: `${sign} 総合${total} 恋愛${love} 仕事${work} 金運${money}`,
      };
    }

    case "numerology": {
      const life = lifePathNumber(input.birthday!);
      const today = personalDayNumber(input.birthday!, input.date);
      return {
        kind,
        label: "数秘術",
        details: [
          ["運命数", `${life}（${NUMEROLOGY_MEANINGS[life]}）`],
          ["今日の数", `${today}（${NUMEROLOGY_MEANINGS[today]}）`],
        ],
        title: `運命数 *${life}*・今日の数 *${today}*`,
        tone: "mid",
        summary: `運命数${life} 今日の数${today}`,
      };
    }

    case "name": {
      const name = input.fortuneName!;
      // 性格タイプは名前だけで決める(日付が変わっても同じ)。
      const type = NAME_TYPES[hashString(`name-type:${name}`) % NAME_TYPES.length];
      const total = rollInt(rng, 5);
      const luckyItem = pick(rng, LUCKY_ITEMS);
      return {
        kind,
        label: "名前",
        details: [
          ["名前", name],
          ["性格タイプ", `${type.name}（${type.description}）`],
          ["今日の運勢", `★${total}`],
          ["ラッキーアイテム", luckyItem],
        ],
        title: `*${name}*さん、*${type.name}*`,
        tone: toneFromStars(total),
        luckyItem,
        summary: `${type.name} 今日の運勢★${total}`,
      };
    }
  }
}
