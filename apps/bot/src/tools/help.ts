import { MethodRepository } from "@slackbot/db";
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  COMMAND_CATALOG,
  visibleUsages,
  type CommandEntry,
} from "@slackbot/shared";
import type { BotMethod, MethodContext, MethodResult } from "../method.js";

/** 管理画面の公開ページ「遊び方」。ログインなしで読める */
const DOCS_URL = "https://hinaken-slackbot-admin.oratake.uk/docs";
const DOCS_REPLY = `遊び方(コマンドと賭場のルール): ${DOCS_URL}`;

const ADMIN_URL_RE = /helpくれ|ヘルプくれ/i;
const COMMAND_LIST_RE = /^コマンド一覧$/;

/** 「コマンド一覧」の返答を組み立てる。カテゴリごとに見出しを付け、`hidden` の行は出さない。 */
export function formatCommandList(entries: readonly CommandEntry[]): string {
  const sections = CATEGORY_ORDER.flatMap((category) => {
    const lines = visibleUsages(entries, category).map((u) => `• \`${u.command}\` … ${u.description}`);
    return lines.length === 0 ? [] : [`*${CATEGORY_LABELS[category]}*`, ...lines];
  });
  return ["*コマンド一覧*", ...sections, `賭場のルールは遊び方: ${DOCS_URL}`].join("\n");
}

/**
 * ヘルプ: 「helpくれ」で遊び方(公開ドキュメント)の URL、「コマンド一覧」で使えるコマンドの一覧を返す。
 * `catalog` はテストで差し替えるためのもの。
 */
export function createHelpMethod(catalog: readonly CommandEntry[] = COMMAND_CATALOG): BotMethod {
  return {
    id: "help",
    match(text: string): boolean {
      return ADMIN_URL_RE.test(text) || COMMAND_LIST_RE.test(text.trim());
    },
    async execute(text: string, ctx: MethodContext): Promise<MethodResult> {
      if (!COMMAND_LIST_RE.test(text.trim())) return { text: DOCS_REPLY };
      // 管理画面で OFF にしたメソッドは反応しないので、一覧からも外す。
      const enabled = new Set<string>(
        new MethodRepository(ctx.db)
          .list()
          .filter((m) => m.enabled)
          .map((m) => m.method_id)
      );
      return { text: formatCommandList(catalog.filter((e) => enabled.has(e.id))) };
    },
  };
}
