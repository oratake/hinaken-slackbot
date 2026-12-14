/**
 * ボットのコマンドの定義。bot の「コマンド一覧」・管理画面のメソッド画面・公開ドキュメントは、すべてここを参照する。
 *
 * `id` は DB の `bot_methods.method_id` と同じ値。変えると既存の ON/OFF 設定が失われるので変更しない。
 */

/** 賭場(軍資金を使うもの)・道具・ボット自身の案内。 */
export type CommandCategory = "casino" | "tool" | "system";

/** 「コマンド一覧」やドキュメントでカテゴリを並べる順。 */
export const CATEGORY_ORDER: readonly CommandCategory[] = ["casino", "tool", "system"];

/** 「コマンド一覧」の見出しに使うカテゴリ名。 */
export const CATEGORY_LABELS: Record<CommandCategory, string> = {
  casino: "賭場",
  tool: "ツール",
  system: "ヘルプ",
};

/** コマンド一覧の 1 行。 */
export interface CommandUsage {
  /** Slack に打ち込む例(例: "2D6")。 */
  command: string;
  /** コマンドの横に出す短い説明。 */
  description: string;
  /** 互換のために受け付けるだけで、一覧やドキュメントには出さない。 */
  hidden?: boolean;
}

export interface CommandEntry {
  id: string;
  category: CommandCategory;
  label: string;
  usage: readonly CommandUsage[];
}

export const COMMAND_CATALOG = [
  {
    id: "dedede",
    category: "tool",
    label: "デデデN連ガチャ",
    usage: [{ command: "デデデ3連", description: "デデデガチャを N 回まわす" }],
  },
  {
    id: "dice",
    category: "tool",
    label: "TRPGダイス",
    usage: [{ command: "2D6", description: "M 面ダイスを N 個振る(NDM)" }],
  },
  {
    id: "radix",
    category: "tool",
    label: "進数変換",
    usage: [{ command: "10 to HEX", description: "進数変換(HEX / DEC / BIN、入力は 0x・0b も可)" }],
  },
  {
    id: "fortune",
    category: "tool",
    label: "占い",
    usage: [
      { command: "占い: おみくじ", description: "今日の運勢を占う(タロット / 星座 / 数秘術 / 名前 も選べる。結果は 1 日固定)" },
      { command: "占い: 誕生日 2000-01-01", description: "星座・数秘術に使う誕生日を登録する" },
      { command: "占い: 名前 たろう", description: "名前占いに使う名前を登録する" },
    ],
  },
  {
    id: "wallet",
    category: "casino",
    label: "軍資金",
    usage: [
      { command: "軍資金", description: "自分の軍資金・帝愛への借金・長者番付の順位を見る" },
      // 賭場ごとにあった旧コマンド。慣れた人の入力が無反応にならないよう受け付ける。
      { command: "丁半: 軍資金", description: "「軍資金」と同じ", hidden: true },
      { command: "チンチロ: 軍資金", description: "「軍資金」と同じ", hidden: true },
      { command: "チンチロリン: 軍資金", description: "「軍資金」と同じ", hidden: true },
      { command: "BJ: 軍資金", description: "「軍資金」と同じ", hidden: true },
      { command: "ブラックジャック: 軍資金", description: "「軍資金」と同じ", hidden: true },
    ],
  },
  {
    id: "chohan",
    category: "casino",
    label: "丁半博打",
    usage: [
      { command: "丁半: 丁 $100", description: "丁か半に賭ける" },
    ],
  },
  {
    id: "chinchiro",
    category: "casino",
    label: "チンチロリン",
    usage: [
      { command: "チンチロ: $100", description: "親と勝負。結果のボタンで同額再戦。150戦ごとに協力レイド（報酬は1人1日1回）" },
      { command: "チンチロ: おみくじ", description: "「今日の賽」を引く(1 日 1 回無料)" },
      { command: "チンチロ: 引き直し", description: "賽銭を納めて何度でも引き直せる。覚醒と進捗がリセットされ、再覚醒可能" },
      { command: "チンチロ: 賽銭箱", description: "賽銭箱(ジャックポット)の額を見る" },
    ],
  },
  {
    id: "blackjack",
    category: "casino",
    label: "ブラックジャック",
    usage: [
      { command: "BJ: $100", description: "ディーラーとブラックジャックで勝負する" },
    ],
  },
  {
    id: "repay",
    category: "casino",
    label: "返済",
    usage: [{ command: "返済: $10", description: "帝愛ファイナンスに借金を返す" }],
  },
  {
    id: "help",
    category: "system",
    label: "ヘルプ",
    usage: [
      { command: "コマンド一覧", description: "この一覧を出す" },
      { command: "helpくれ", description: "遊び方(コマンドと賭場のルール)の URL を出す" },
    ],
  },
] as const satisfies readonly CommandEntry[];

/** 区分 `category` のコマンドのうち、一覧やドキュメントに出すもの(`hidden` を除く)。 */
export function visibleUsages(entries: readonly CommandEntry[], category: CommandCategory): CommandUsage[] {
  return entries.filter((e) => e.category === category).flatMap((e) => e.usage.filter((u) => !u.hidden));
}

export type MethodId = (typeof COMMAND_CATALOG)[number]["id"];

export const METHOD_IDS: MethodId[] = COMMAND_CATALOG.map((c) => c.id);
