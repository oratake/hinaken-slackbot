import { MethodRepository } from "@slackbot/db";
import type { BotMethod, MethodContext, MethodResult } from "../method.js";

const ADMIN_URL = "https://hinaken-slackbot-admin.oratake.uk/";

const ADMIN_URL_RE = /helpくれ|ヘルプくれ/i;
const COMMAND_LIST_RE = /^コマンド一覧$/;

/** Builds the 「コマンド一覧」 reply from the methods' usage entries. */
export function formatCommandList(methods: BotMethod[]): string {
  const lines = methods.flatMap((m) => (m.usage ?? []).map((u) => `• \`${u.command}\` … ${u.description}`));
  return ["*コマンド一覧*", ...lines, `詳しくは管理画面: ${ADMIN_URL}`].join("\n");
}

/**
 * ヘルプ: 「helpくれ」で管理画面の URL、「コマンド一覧」で使えるコマンドの一覧を返す。
 * `getMethods` is read at reply time so the list follows the registered methods.
 */
export function createHelpMethod(getMethods: () => BotMethod[]): BotMethod {
  const helpMethod: BotMethod = {
    id: "help",
    category: "tool",
    label: "ヘルプ",
    usage: [
      { command: "コマンド一覧", description: "この一覧を出す" },
      { command: "helpくれ", description: "管理画面の URL を出す" },
    ],
    match(text: string): boolean {
      return ADMIN_URL_RE.test(text) || COMMAND_LIST_RE.test(text.trim());
    },
    async execute(text: string, ctx: MethodContext): Promise<MethodResult> {
      if (!COMMAND_LIST_RE.test(text.trim())) return { text: ADMIN_URL };
      // Methods turned off in the admin UI would not answer, so leave them out.
      const enabled = new Set(
        new MethodRepository(ctx.db)
          .list()
          .filter((m) => m.enabled)
          .map((m) => m.method_id as string)
      );
      return { text: formatCommandList(getMethods().filter((m) => enabled.has(m.id))) };
    },
  };
  return helpMethod;
}
