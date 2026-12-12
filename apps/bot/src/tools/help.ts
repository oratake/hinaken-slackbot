import { MethodRepository } from "@slackbot/db";
import { CATEGORY_LABELS, COMMAND_CATALOG, type CommandCategory, type CommandEntry } from "@slackbot/shared";
import type { BotMethod, MethodContext, MethodResult } from "../method.js";

const ADMIN_URL = "https://hinaken-slackbot-admin.oratake.uk/";

const ADMIN_URL_RE = /helpくれ|ヘルプくれ/i;
const COMMAND_LIST_RE = /^コマンド一覧$/;

/** 「コマンド一覧」の返答を組み立てる。カテゴリごとに見出しを付け、`hidden` の行は出さない。 */
export function formatCommandList(entries: readonly CommandEntry[]): string {
  const sections = (Object.keys(CATEGORY_LABELS) as CommandCategory[]).flatMap((category) => {
    const lines = entries
      .filter((e) => e.category === category)
      .flatMap((e) => e.usage.filter((u) => !u.hidden).map((u) => `• \`${u.command}\` … ${u.description}`));
    return lines.length === 0 ? [] : [`*${CATEGORY_LABELS[category]}*`, ...lines];
  });
  return ["*コマンド一覧*", ...sections, `詳しくは管理画面: ${ADMIN_URL}`].join("\n");
}

/**
 * ヘルプ: 「helpくれ」で管理画面の URL、「コマンド一覧」で使えるコマンドの一覧を返す。
 * `catalog` はテストで差し替えるためのもの。
 */
export function createHelpMethod(catalog: readonly CommandEntry[] = COMMAND_CATALOG): BotMethod {
  return {
    id: "help",
    match(text: string): boolean {
      return ADMIN_URL_RE.test(text) || COMMAND_LIST_RE.test(text.trim());
    },
    async execute(text: string, ctx: MethodContext): Promise<MethodResult> {
      if (!COMMAND_LIST_RE.test(text.trim())) return { text: ADMIN_URL };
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
