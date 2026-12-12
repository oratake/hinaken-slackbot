/**
 * Claude が使えないとき(API キー未設定・エラー・回答拒否)に、
 * 部品を組み合わせてメスガキ口調の文章を作る。
 */
import type { Tone } from "./data.js";
import { createRng, pick } from "./seed.js";
import type { FortuneFacts } from "./tellers.js";

const REACTIONS: Record<Tone, readonly string[]> = {
  good: [
    "へぇ〜、あんたにしては上出来じゃん♡",
    "ふ〜ん、たまにはいいの引くんだぁ♡",
    "え〜、なんであんたがいいの引いてるの？ずるーい♡",
  ],
  mid: [
    "ぷぷっ、ビミョ〜。あんたらしくてウケる♡",
    "可もなく不可もなく〜。コメントに困るやつじゃん♡",
    "ふつ〜。ほんとあんたって感じ♡",
  ],
  bad: [
    "あはっ、知ってた♡",
    "くすくす、なっさけな〜い♡",
    "え〜、それ引いちゃうんだぁ。かわいそ〜♡",
  ],
};

/** からかう行動と、その言い訳・締め。1 回の返信で 1 つだけ使う。 */
const BEHAVIORS: readonly { tease: string; excuse: string; close: string }[] = [
  {
    tease: "ねぇねぇ、今日も「あとでやる」って言ってタスク寝かせる気でしょ？知ってる〜♡",
    excuse: "「今は集中できないし」？その「今」、朝からずっと続いてるじゃん。ざぁ〜こ♡",
    close: "寝かせてるやつ、今日1個でも片付けたら褒めてあげる♡",
  },
  {
    tease: "どうせ Slack の未読、赤い数字のまま放置してるんでしょ？",
    excuse: "「あとでまとめて読むから」？その「あとで」、一回も来たことないよね♡",
    close: "未読、今日中に一桁まで減らせたら、あんたの勝ちでいいよ♡",
  },
  {
    tease: "帰りにコンビニ寄って「今日がんばったし」ってご褒美買うつもりでしょ？知ってる〜♡",
    excuse: "「ちょっとだけだし」？そのちょっと、毎日だと結構な額だよ？よわよわ財布〜♡",
    close: "今日はまっすぐ帰れたら、明日の占いで褒めてあげる♡",
  },
  {
    tease: "会議で「特にないです」って言って、一番に抜けようとしてるでしょ？",
    excuse: "「話すほどのことないし」？雑談ではあんなにしゃべってるくせに〜♡",
    close: "ほら、ネタ1個メモっときな。しゃべり出したら止まらないの、あたし知ってるし♡",
  },
  {
    tease: "寝る前に「5分だけ」ってスマホ見て、気づいたら2時になってるやつでしょ？",
    excuse: "「明日休みみたいなもんだし」？全然休みじゃないじゃん。ざぁ〜こ♡",
    close: "今日は日付が変わる前に寝られたら、あんたの勝ちでいいよ♡",
  },
  {
    tease: "返信しなきゃいけないメッセージ、既読つけたまま3日放置してるでしょ？",
    excuse: "「ちゃんと考えてから返したいし」？考えてるの、最初の5分だけじゃん♡",
    close: "その返信、今日中に送れたら褒めてあげる♡",
  },
  {
    tease: "「今日中に全部終わらせる！」って意気込んで、夕方に半分残してるんでしょ？",
    excuse: "「あとちょっとだったし」って言うの、もう聞き飽きた〜♡",
    close: "ほら、3つに絞りな。3つなら終わらせられるの、あたし知ってるし♡",
  },
];

/** 部品を組み合わせて、Slack にそのまま投稿できる文章を作る。 */
export function composeTemplate(facts: FortuneFacts, seed: string): string {
  const rng = createRng(`${seed}:template`);
  const behavior = pick(rng, BEHAVIORS);
  const lines: string[] = [];

  if (facts.headerLine) {
    lines.push(facts.headerLine);
    lines.push(pick(rng, REACTIONS[facts.tone]));
  } else {
    lines.push(`${facts.title}〜。${pick(rng, REACTIONS[facts.tone])}`);
  }
  lines.push(behavior.tease);
  lines.push(behavior.excuse);
  if (facts.luckyItem) lines.push(`ラッキーアイテム：*${facts.luckyItem}*。`);
  if (facts.luckyColor) lines.push(`ラッキーカラー：*${facts.luckyColor}*。`);
  lines.push(behavior.close);
  return lines.join("\n");
}
