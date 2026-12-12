import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@slackbot/db";
import type { DrizzleDB } from "@slackbot/db";
import type { BotMethod, MethodContext } from "../method.js";
import { createHelpMethod, formatCommandList } from "./help.js";
import { methods } from "../registry.js";

const ADMIN_URL = "https://hinaken-slackbot-admin.oratake.uk/";

const fooMethod: BotMethod = {
  id: "foo",
  category: "tool",
  label: "Foo",
  usage: [{ command: "foo", description: "Foo をする" }],
  match: () => false,
  execute: async () => undefined,
};
const barMethod: BotMethod = {
  id: "bar",
  category: "tool",
  label: "Bar",
  usage: [{ command: "bar", description: "Bar をする" }],
  match: () => false,
  execute: async () => undefined,
};

const helpMethod = createHelpMethod(() => [fooMethod, barMethod, helpMethod]);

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

  it("returns the admin URL", async () => {
    const result = await helpMethod.execute("helpくれ", {} as never);
    expect(result?.text).toBe(ADMIN_URL);
  });

  it("lists only enabled methods for 'コマンド一覧'", async () => {
    const ctx = ctxWithMethods({ foo: true, bar: false, help: true });
    const result = await helpMethod.execute("コマンド一覧", ctx);
    expect(result?.text).toBe(
      [
        "*コマンド一覧*",
        "• `foo` … Foo をする",
        "• `コマンド一覧` … この一覧を出す",
        "• `helpくれ` … 管理画面の URL を出す",
        `詳しくは管理画面: ${ADMIN_URL}`,
      ].join("\n")
    );
  });
});

describe("registered methods", () => {
  it("all have at least one usage line", () => {
    for (const m of methods) expect(m.usage?.length, m.id).toBeGreaterThan(0);
  });

  it("each usage example is answered by its own method", () => {
    for (const m of methods) {
      for (const u of m.usage ?? []) {
        expect(methods.find((x) => x.match(u.command))?.id, u.command).toBe(m.id);
      }
    }
  });

  it("formats every registered method", () => {
    const text = formatCommandList(methods);
    expect(text).toContain("`2D6`");
    expect(text).toContain("`チンチロ: $100`");
  });
});
