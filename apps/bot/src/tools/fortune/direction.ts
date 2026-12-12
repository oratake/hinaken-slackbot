/**
 * 文章の「方向づけ」(からかうネタの場面・締めの型・使う口癖)をコードで選ぶ。
 *
 * 占いは 1 種類ずつ別々に Claude を呼ぶので、Claude 任せにすると
 * 同じ日の占いどうしでネタや締めが重なりやすい。ここで乱数で振り分け、
 * その日すでに使った場面・締めを避ける。
 */
import { createRng, pick } from "./seed.js";

export interface Direction {
  /** からかうネタの場面。 */
  scene: string;
  /** 締めの型。 */
  closing: string;
  /** 今回使う口癖の型。 */
  expressions: string[];
}

interface Scene {
  text: string;
  /** この月のときだけ使う(季節もの)。省略時はいつでも。 */
  months?: number[];
}

export const SCENES: readonly Scene[] = [
  { text: "Slack の未読や返信を後回しにする" },
  { text: "会議で発言せずにやり過ごす、または会議が長引く" },
  { text: "帰りのコンビニで「ご褒美」を買う" },
  { text: "寝る前のスマホで夜更かしする" },
  { text: "タスクを「あとでやる」と寝かせる" },
  { text: "締め切り直前になって慌てる" },
  { text: "通販やセールのカートに商品をためこむ" },
  { text: "ランチを決められない、または毎日同じ店に行く" },
  { text: "休憩のつもりのスマホが長引く" },
  { text: "頼まれごとを断れず、自分の作業が遅れる" },
  { text: "ToDo リストを作っただけで満足する" },
  { text: "朝ギリギリまで布団から出られない" },
  { text: "机の上やデスクトップのファイルが散らかっている" },
  { text: "寒さを理由に動かない", months: [12, 1, 2] },
  { text: "年末の大掃除や片付けを先送りする", months: [12] },
  { text: "暑さを理由にだらける", months: [7, 8] },
];

export const CLOSINGS: readonly string[] = [
  "ご褒美（例：「〜できたら褒めてあげる♡」）",
  "勝負（例：「〜できたら、あんたの勝ちでいいよ♡」）",
  "命令＋見抜き（例：「ほら、3つに絞りな。3つなら終わらせられるの、あたし知ってるし♡」）",
  "明日につなげる（例：「〜できたら、明日の占いで褒めてあげる♡」）",
  "条件つきの格上げ（例：「〜できたら、〇〇として認めてあげる♡」）",
];

export const EXPRESSIONS: readonly string[] = [
  "笑い声（ぷぷっ／あはっ／くすくす）",
  "語尾を伸ばす・ひらがなで崩す（〜なんだぁ？／なっさけな〜い）",
  "同じ言葉を重ねる（よわよわ／ざこざこ／えらいえらい）",
  "相手の考えを先読みして煽る（〜って思ってるでしょ？知ってる〜♡）",
  "哀れむふりをして煽る（かわいそ〜♡／よかったね？）",
  "赤ちゃん言葉でからかう（〜でちゅか〜？）",
  "絡んでいく（ねぇねぇ／え〜？／へぇ〜）",
  "ざこ煽り（ざぁ〜こ♡）",
];

export interface UsedDirections {
  scenes: Set<string>;
  closings: Set<string>;
  /** 口癖の型ごとの、その日に使った回数。省略時は避けない。 */
  expressions?: Map<string, number>;
}

/** 候補から、使っていないものを優先して 1 つ選ぶ。全部使っていたら全体から選ぶ。 */
function pickUnused(rng: () => number, items: readonly string[], used: Set<string>): string {
  const unused = items.filter((item) => !used.has(item));
  return pick(rng, unused.length > 0 ? unused : items);
}

/**
 * 3 つの口癖の型を重複なく選ぶ。その日に使った回数が少ない型から順に選び、
 * 同じ回数の型どうしの中ではランダムに選ぶ。
 */
function pickExpressions(rng: () => number, counts: Map<string, number>): string[] {
  const tiers = [...new Set(EXPRESSIONS.map((e) => counts.get(e) ?? 0))].sort((a, b) => a - b);
  const chosen: string[] = [];
  for (const tier of tiers) {
    const pool = EXPRESSIONS.filter((e) => (counts.get(e) ?? 0) === tier);
    while (chosen.length < 3 && pool.length > 0) {
      chosen.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
    }
  }
  return chosen;
}

export function chooseDirection(seed: string, month: number, used: UsedDirections): Direction {
  const rng = createRng(`${seed}:direction`);
  const scenes = SCENES.filter((s) => !s.months || s.months.includes(month)).map((s) => s.text);
  return {
    scene: pickUnused(rng, scenes, used.scenes),
    closing: pickUnused(rng, CLOSINGS, used.closings),
    expressions: pickExpressions(rng, used.expressions ?? new Map()),
  };
}
