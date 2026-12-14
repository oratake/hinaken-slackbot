import { describe, it, expect, vi, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@slackbot/db";
import { FortuneResultRepository, UserProfileRepository } from "@slackbot/db";
import type { DrizzleDB } from "@slackbot/db";
import type { MethodContext } from "../../method.js";
import { createFortuneMethod, fixSlackBold, normalizeBirthday, normalizeFortuneName, parseFortuneCommand } from "./index.js";
import { chooseDirection, CLOSINGS, EXPRESSIONS, SCENES } from "./direction.js";
import { buildUserMessage } from "./prompt.js";
import { addDays, createRng, jstDate, weekdayJa } from "./seed.js";
import { composeTemplate } from "./template.js";
import { lifePathNumber, personalDayNumber, reduceNumber, tell, zodiacSign } from "./tellers.js";
import { sanitizeOutput, type FortuneWriter } from "./writer.js";

function setupDb(): DrizzleDB {
  const sqlite = new Database(":memory:");
  const db = drizzle(sqlite, { schema });
  sqlite.exec(`
    CREATE TABLE user_profiles (
      user_id TEXT PRIMARY KEY,
      birthday TEXT,
      fortune_name TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE fortune_results (
      user_id TEXT NOT NULL,
      date TEXT NOT NULL,
      kind TEXT NOT NULL,
      facts TEXT NOT NULL,
      text TEXT NOT NULL,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, date, kind)
    );
  `);
  return db as unknown as DrizzleDB;
}

function makeCtx(db: DrizzleDB, user = "U123"): MethodContext {
  return {
    event: { type: "message", text: "", user, channel: "C123" },
    client: { chat: { postMessage: vi.fn() } },
    db,
  } as unknown as MethodContext;
}

/** 2026-12-11 10:00 JST */
const NOW = new Date("2026-12-11T01:00:00Z");

describe("seed", () => {
  it("returns the same sequence for the same seed", () => {
    const a = createRng("U1:2026-12-11:tarot");
    const b = createRng("U1:2026-12-11:tarot");
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("returns a different sequence for a different seed", () => {
    expect(createRng("U1:2026-12-11:tarot")()).not.toEqual(createRng("U2:2026-12-11:tarot")());
  });

  it("uses JST for the date boundary", () => {
    expect(jstDate(new Date("2026-12-10T14:59:59Z"))).toBe("2026-12-10");
    expect(jstDate(new Date("2026-12-10T15:00:00Z"))).toBe("2026-12-11");
  });

  it("adds days and returns weekdays", () => {
    expect(addDays("2026-12-01", -1)).toBe("2026-11-30");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekdayJa("2026-12-11")).toBe("金");
  });
});

describe("tellers", () => {
  it.each([
    ["1993-02-04", "みずがめ座"],
    ["2000-01-19", "やぎ座"],
    ["2000-01-20", "みずがめ座"],
    ["2000-12-21", "いて座"],
    ["2000-12-22", "やぎ座"],
    ["2000-03-21", "おひつじ座"],
  ])("zodiacSign(%s) = %s", (birthday, sign) => {
    expect(zodiacSign(birthday)).toBe(sign);
  });

  it("reduces numbers, keeping master numbers only when asked", () => {
    expect(reduceNumber(28)).toBe(1);
    expect(reduceNumber(29)).toBe(2);
    expect(reduceNumber(29, true)).toBe(11);
  });

  it("computes the life path and personal day numbers", () => {
    expect(lifePathNumber("1993-02-04")).toBe(1);
    expect(personalDayNumber("1993-02-04", "2026-12-10")).toBe(2);
    expect(personalDayNumber("1993-02-04", "2026-12-11")).toBe(3);
  });

  it("gives the same result for the same user and day, and builds the star header", () => {
    const input = { userId: "U1", date: "2026-12-11", birthday: "1993-02-04" };
    const a = tell("zodiac", input);
    expect(tell("zodiac", input)).toEqual(a);
    expect(a.headerLine).toMatch(/^\*みずがめ座\*　総合 [★☆]{5}　恋愛 [★☆]{5}　仕事 [★☆]{5}　金運 [★☆]{5}$/);
  });

  it("keeps the name type fixed across days", () => {
    const day1 = tell("name", { userId: "U1", date: "2026-12-10", fortuneName: "たろう" });
    const day2 = tell("name", { userId: "U1", date: "2026-12-11", fortuneName: "たろう" });
    expect(day1.details[1]).toEqual(day2.details[1]);
  });
});

describe("parseFortuneCommand", () => {
  it.each([
    ["占い", { type: "usage" }],
    ["占い:", { type: "usage" }],
    ["占い: なにか", { type: "usage" }],
    ["占い: 誕生日 1993-02-04", { type: "registerBirthday", value: "1993-02-04" }],
    ["占い：名前 たろう", { type: "registerName", value: "たろう" }],
  ])("%s", (text, expected) => {
    expect(parseFortuneCommand(text)).toEqual(expected);
  });

  it.each([
    ["占い: おみくじ", "omikuji"],
    ["占い：タロット", "tarot"],
    ["占い: 星座", "zodiac"],
    ["占い: 数秘術", "numerology"],
    ["占い: 名前", "name"],
  ])("%s → %s", (text, kind) => {
    const cmd = parseFortuneCommand(text);
    expect(cmd?.type === "fortune" && cmd.info.kind).toBe(kind);
  });

  it("does not match other messages", () => {
    expect(parseFortuneCommand("占いたい")).toBeNull();
    expect(parseFortuneCommand("今日の占い")).toBeNull();
  });
});

describe("fixSlackBold", () => {
  const Z = "\u200B";
  it("wraps bold markers with zero-width spaces so Slack renders them next to Japanese", () => {
    expect(fixSlackBold("*大吉*〜。")).toBe(`${Z}*大吉*${Z}〜。`);
    expect(fixSlackBold("ラッキーアイテム：*ホットのお茶*。")).toBe(`ラッキーアイテム：${Z}*ホットのお茶*${Z}。`);
    expect(fixSlackBold("運命数 *1*・今日の数 *3*")).toBe(`運命数 ${Z}*1*${Z}・今日の数 ${Z}*3*${Z}`);
  });
  it("converts Markdown **bold** and is idempotent", () => {
    expect(fixSlackBold("**中吉**だよ")).toBe(`${Z}*中吉*${Z}だよ`);
    const once = fixSlackBold("*たろう*さん、*熱血タイプ*");
    expect(fixSlackBold(once)).toBe(once);
  });
  it("leaves lone asterisks and multi-line spans alone", () => {
    expect(fixSlackBold("記号（< > * ` ）")).toBe("記号（< > * ` ）");
    expect(fixSlackBold("a *b\nc* d")).toBe("a *b\nc* d");
  });
});

describe("validation", () => {
  it.each([
    ["1993-02-04", "1993-02-04"],
    ["1993/2/4", "1993-02-04"],
    ["1993年2月4日", "1993-02-04"],
    ["1993-02-30", null],
    ["2027-01-01", null],
    ["1800-01-01", null],
    ["19930204", null],
  ])("normalizeBirthday(%s)", (input, expected) => {
    expect(normalizeBirthday(input, "2026-12-11")).toBe(expected);
  });

  it("rejects names that could become mentions or are too long", () => {
    expect(normalizeFortuneName("たろう")).toBe("たろう");
    expect(normalizeFortuneName("<!channel>")).toBeNull();
    expect(normalizeFortuneName("あ".repeat(21))).toBeNull();
  });

  it("neutralizes Slack mentions in Claude output", () => {
    expect(sanitizeOutput("<!channel> こんにちは @here")).not.toMatch(/<!channel>|@here\b/);
  });
});

describe("chooseDirection", () => {
  const none = () => ({ scenes: new Set<string>(), closings: new Set<string>() });

  it("is deterministic and picks three different expressions", () => {
    const a = chooseDirection("U1:2026-12-11:tarot", 12, none());
    expect(chooseDirection("U1:2026-12-11:tarot", 12, none())).toEqual(a);
    expect(new Set(a.expressions).size).toBe(3);
  });

  it("avoids scenes and closings already used", () => {
    const allScenesButOne = SCENES.filter((s) => !s.months).map((s) => s.text);
    const keepScene = allScenesButOne.pop()!;
    const used = { scenes: new Set(allScenesButOne), closings: new Set(CLOSINGS.slice(1)) };
    for (const seed of ["a", "b", "c", "d"]) {
      const d = chooseDirection(seed, 6, used);
      expect(d.scene).toBe(keepScene);
      expect(d.closing).toBe(CLOSINGS[0]);
    }
  });

  it("prefers the expressions used least that day", () => {
    // 6 つは 1 回ずつ使用済み、残り 2 つは未使用。
    const once = new Map(EXPRESSIONS.slice(0, 6).map((e) => [e, 1]));
    // 全部 1 回使ったうえで、5 つは 2 回目も使用済み。
    const twice = new Map(EXPRESSIONS.map((e, i) => [e, i < 5 ? 2 : 1]));
    for (const seed of ["a", "b", "c", "d"]) {
      const d1 = chooseDirection(seed, 12, { scenes: new Set(), closings: new Set(), expressions: once });
      expect(d1.expressions).toEqual(expect.arrayContaining(EXPRESSIONS.slice(6)));
      expect(new Set(d1.expressions).size).toBe(3);
      const d2 = chooseDirection(seed, 12, { scenes: new Set(), closings: new Set(), expressions: twice });
      expect([...d2.expressions].sort()).toEqual([...EXPRESSIONS.slice(5)].sort());
    }
  });

  it("uses seasonal scenes only in their months", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(chooseDirection(`s${i}`, 6, none()).scene);
    expect(seen.has("寒さを理由に動かない")).toBe(false);
    expect(seen.has("年末の大掃除や片付けを先送りする")).toBe(false);
  });
});

describe("prompt and template", () => {
  it("passes the facts, date and previous result to Claude", () => {
    const facts = tell("omikuji", { userId: "U1", date: "2026-12-11" });
    const direction = chooseDirection("seed", 12, { scenes: new Set(), closings: new Set() });
    const msg = buildUserMessage(facts, direction, "2026-12-11", {
      date: "2026-12-10",
      summary: "運勢: 中吉",
      text: "昨日の文章",
    });
    expect(msg).toContain(`ネタの場面: ${direction.scene}`);
    expect(msg).toContain(`締めの型: ${direction.closing}`);
    expect(msg).toContain(`使う口癖: ${direction.expressions.join("、")}`);
    expect(msg).toContain("占い: おみくじ");
    expect(msg).toContain("日付: 2026-12-11（金）");
    expect(msg).toContain("季節: 冬（12月）");
    expect(msg).toContain("前日の結果: 2026-12-10 運勢: 中吉");
    expect(msg).toContain("昨日の文章");
  });

  it("builds template text that keeps the computed values", () => {
    const facts = tell("zodiac", { userId: "U1", date: "2026-12-11", birthday: "1993-02-04" });
    const text = composeTemplate(facts, "seed");
    expect(text.split("\n")[0]).toBe(facts.headerLine);
    expect(text).toContain(`*${facts.luckyColor}*`);
  });
});

describe("fortuneMethod", () => {
  let db: DrizzleDB;
  let writer: FortuneWriter & { write: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    db = setupDb();
    writer = { write: vi.fn().mockResolvedValue("AIが書いた文章♡") };
  });

  it("shows usage and replies as the fortune teller", async () => {
    const method = createFortuneMethod({ writer, now: () => NOW });
    const res = await method.execute("占い", makeCtx(db));
    expect(res?.text).toContain("占い: おみくじ");
    expect(res?.username).toBe("占いの館");
    expect(res?.iconEmoji).toBe(":mesugaki:");
  });

  it("asks for a birthday before zodiac, then works after registering", async () => {
    const method = createFortuneMethod({ writer, now: () => NOW });
    const ctx = makeCtx(db);

    expect((await method.execute("占い: 星座", ctx))?.text).toContain("占い: 誕生日");
    expect(writer.write).not.toHaveBeenCalled();

    expect((await method.execute("占い: 誕生日 1993/2/4", ctx))?.text).toContain("1993-02-04");
    expect(new UserProfileRepository(db).get("U123")?.birthday).toBe("1993-02-04");

    const res = await method.execute("占い: 星座", ctx);
    const lines = res!.text.split("\n");
    expect(lines[0]).toMatch(/^\u200B\*みずがめ座\*\u200B　総合/);
    expect(lines[1]).toBe("AIが書いた文章♡");
  });

  it("returns the saved text for the rest of the day without calling Claude again", async () => {
    const method = createFortuneMethod({ writer, now: () => NOW });
    const ctx = makeCtx(db);
    const first = await method.execute("占い: おみくじ", ctx);
    const second = await method.execute("占い: おみくじ", ctx);
    expect(second?.text).toBe(first?.text);
    expect(writer.write).toHaveBeenCalledTimes(1);
    expect(new FortuneResultRepository(db).get("U123", "2026-12-11", "omikuji")?.source).toBe("ai");
  });

  it("passes yesterday's result of the same kind to Claude", async () => {
    const ctx = makeCtx(db);
    await createFortuneMethod({ writer, now: () => new Date("2026-12-10T01:00:00Z") }).execute("占い: タロット", ctx);
    await createFortuneMethod({ writer, now: () => NOW }).execute("占い: タロット", ctx);
    const userMessage = writer.write.mock.calls[1][1] as string;
    expect(userMessage).toContain("前日の結果: 2026-12-10 カード:");
    expect(userMessage).toContain("AIが書いた文章♡");
  });

  it("gives other fortunes of the same day a different scene and closing", async () => {
    const method = createFortuneMethod({ writer, now: () => NOW });
    const ctx = makeCtx(db);
    await method.execute("占い: おみくじ", ctx);
    await method.execute("占い: タロット", ctx);
    const field = (msg: string, key: string) => msg.split("\n").find((l) => l.startsWith(`${key}: `));
    const [first, second] = writer.write.mock.calls.map((c) => c[1] as string);
    expect(field(second, "ネタの場面")).not.toBe(field(first, "ネタの場面"));
    expect(field(second, "締めの型")).not.toBe(field(first, "締めの型"));
  });

  it("does not repeat expression types between the first fortunes of a day", async () => {
    const method = createFortuneMethod({ writer, now: () => NOW });
    const ctx = makeCtx(db);
    await method.execute("占い: おみくじ", ctx);
    await method.execute("占い: タロット", ctx);
    const exprs = writer.write.mock.calls.map((c) =>
      (c[1] as string)
        .split("\n")
        .find((l) => l.startsWith("使う口癖: "))!
        .slice("使う口癖: ".length)
        .split("、")
    );
    expect(exprs[0].filter((e) => exprs[1].includes(e))).toEqual([]);
  });

  it("falls back to template text when Claude fails or is not configured", async () => {
    writer.write.mockResolvedValue(null);
    const ctx = makeCtx(db);
    const res = await createFortuneMethod({ writer, now: () => NOW }).execute("占い: おみくじ", ctx);
    expect(res?.text).toMatch(/^\u200B\*(大吉|中吉|小吉|吉|末吉|凶)\*\u200B〜。/);
    expect(new FortuneResultRepository(db).get("U123", "2026-12-11", "omikuji")?.source).toBe("template");

    const noWriter = await createFortuneMethod({ writer: null, now: () => NOW }).execute("占い: タロット", ctx);
    expect(noWriter?.text).toMatch(/^\u200B\*[0IVX]+ .+（(正|逆)位置）\*\u200B〜。/);
  });

  it("registers a name and uses it for the name fortune", async () => {
    const method = createFortuneMethod({ writer, now: () => NOW });
    const ctx = makeCtx(db);
    expect((await method.execute("占い: 名前", ctx))?.text).toContain("占い: 名前 たろう");
    await method.execute("占い: 名前 たろう", ctx);
    await method.execute("占い: 名前", ctx);
    expect(writer.write.mock.calls[0][1]).toContain("名前: たろう");
  });
});
