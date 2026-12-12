/**
 * ボットのコマンドの定義。bot の「コマンド一覧」・管理画面のメソッド画面・公開ドキュメントは、すべてここを参照する。
 *
 * `id` は DB の `bot_methods.method_id` と同じ値。変えると既存の ON/OFF 設定が失われるので変更しない。
 */

/** 賭場(軍資金を使うもの)・道具・ボット自身の案内。 */
export type CommandCategory = "casino" | "tool" | "system";

/** 「コマンド一覧」の見出しに使うカテゴリ名。並び順もこの順。 */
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
    id: "chohan",
    category: "casino",
    label: "丁半博打",
    usage: [
      { command: "丁半: 丁 $100", description: "丁か半に賭ける" },
      { command: "丁半: 軍資金", description: "自分の軍資金を見る" },
    ],
  },
  {
    id: "chinchiro",
    category: "casino",
    label: "チンチロリン",
    usage: [
      { command: "チンチロ: $100", description: "親とチンチロリンで勝負する" },
      { command: "チンチロ: 軍資金", description: "自分の軍資金を見る" },
    ],
  },
  {
    id: "blackjack",
    category: "casino",
    label: "ブラックジャック",
    usage: [
      { command: "BJ: $100", description: "ディーラーとブラックジャックで勝負する" },
      { command: "BJ: 軍資金", description: "自分の軍資金を見る" },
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
      { command: "helpくれ", description: "管理画面の URL を出す" },
    ],
  },
] as const satisfies readonly CommandEntry[];

export type MethodId = (typeof COMMAND_CATALOG)[number]["id"];

export const METHOD_IDS: MethodId[] = COMMAND_CATALOG.map((c) => c.id);

export const METHOD_LABELS = Object.fromEntries(COMMAND_CATALOG.map((c) => [c.id, c.label])) as Record<
  MethodId,
  string
>;
