import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@slackbot/db";
import type { DrizzleDB } from "@slackbot/db";
import { COMMAND_CATALOG, METHOD_IDS, type CommandEntry } from "@slackbot/shared";
import type { MethodContext } from "../method.js";
import { createHelpMethod, formatCommandList } from "./help.js";
import { methods } from "../registry.js";

const DOCS_URL = "https://hinaken-slackbot-admin.oratake.uk/docs";

const catalog: CommandEntry[] = [
  { id: "foo", category: "tool", label: "Foo", usage: [{ command: "foo", description: "Foo をする" }] },
  { id: "bar", category: "tool", label: "Bar", usage: [{ command: "bar", description: "Bar をする" }] },
  {
    id: "baz",
    category: "casino",
    label: "Baz",
    usage: [
      { command: "baz", description: "Baz をする" },
      { command: "baz: 旧", description: "互換", hidden: true },
    ],
  },
  ...COMMAND_CATALOG.filter((c) => c.id === "help"),
];

const helpMethod = createHelpMethod(catalog);

function ctxWithMethods(enabled: Record<string, boolean>): MethodContext {
  const sqlite = new Database(":memory:");
  sqlite.exec(`CREATE TABLE bot_methods (method_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1);`);
  const insert = sqlite.prepare("INSERT INTO bot_methods (method_id, enabled) VALUES (?, ?)");
  for (const [id, on] of Object.entries(enabled)) insert.run(id, on ? 1 : 0);
  const db = drizzle(sqlite, { schema }) as unknown as DrizzleDB;
  return { event: { type: "message" }, client: {} as never, db };
}

describe("helpMethod", () => {
  it("matches 'helpくれ'", () => {
    expect(helpMethod.match("helpくれ")).toBe(true);
  });

  it("matches 'ヘルプくれ'", () => {
    expect(helpMethod.match("ヘルプくれ")).toBe(true);
  });

  it("matches case-insensitively", () => {
    expect(helpMethod.match("HELPくれ")).toBe(true);
  });

  it("matches 'コマンド一覧' only as the whole message", () => {
    expect(helpMethod.match("コマンド一覧")).toBe(true);
    expect(helpMethod.match(" コマンド一覧 ")).toBe(true);
    expect(helpMethod.match("コマンド一覧ってどこ?")).toBe(false);
  });

  it("does not match unrelated text", () => {
    expect(helpMethod.match("デデデ3連")).toBe(false);
    expect(helpMethod.match("2D6")).toBe(false);
    expect(helpMethod.match("help")).toBe(false);
  });

  it("returns the docs URL", async () => {
    const result = await helpMethod.execute("helpくれ", {} as never);
    expect(result?.text).toBe(`遊び方(コマンドと賭場のルール): ${DOCS_URL}`);
  });

  it("lists only enabled methods for 'コマンド一覧'", async () => {
    const ctx = ctxWithMethods({ foo: true, bar: false, baz: true, help: true });
    const result = await helpMethod.execute("コマンド一覧", ctx);
    expect(result?.text).toBe(
      [
        "*コマンド一覧*",
        "*賭場*",
        "• `baz` … Baz をする",
        "*ツール*",
        "• `foo` … Foo をする",
        "*ヘルプ*",
        "• `コマンド一覧` … この一覧を出す",
        "• `helpくれ` … 遊び方(コマンドと賭場のルール)の URL を出す",
        `賭場のルールは遊び方: ${DOCS_URL}`,
      ].join("\n")
    );
  });
});

describe("registered methods", () => {
  it("are registered under their own catalog id", () => {
    expect(methods.map((m) => m.id)).toEqual(METHOD_IDS);
  });

  it("each catalog entry has at least one listed usage line", () => {
    const entries: readonly CommandEntry[] = COMMAND_CATALOG;
    for (const c of entries) expect(c.usage.filter((u) => !u.hidden).length, c.id).toBeGreaterThan(0);
  });

  it("each usage example is answered by its own method", () => {
    for (const c of COMMAND_CATALOG) {
      for (const u of c.usage) {
        expect(methods.find((x) => x.match(u.command))?.id, u.command).toBe(c.id);
      }
    }
  });

  it("formats the whole catalog", () => {
    const text = formatCommandList(COMMAND_CATALOG);
    expect(text).toContain("`2D6`");
    expect(text).toContain("`チンチロ: $100`");
  });
});
