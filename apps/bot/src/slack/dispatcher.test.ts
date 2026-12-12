import { describe, it, expect, vi, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@slackbot/db";
import { ChannelRepository, MethodRepository, EventRepository } from "@slackbot/db";
import { methods } from "../registry.js";
import { createDispatcher } from "./dispatcher.js";

function setupDb() {
  const sqlite = new Database(":memory:");
  sqlite.pragma("journal_mode = WAL");
  const db = drizzle(sqlite, { schema });

  // Create tables manually for in-memory test.
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS allowed_channels (
      channel_id TEXT PRIMARY KEY,
      channel_name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS bot_methods (
      method_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS processed_events (
      event_id TEXT PRIMARY KEY,
      processed_at TEXT NOT NULL
    );
  `);

  return { db, sqlite };
}

function makeEvent(overrides: Partial<schema.ProcessedEventRow & { text?: string; channel?: string; event_id?: string; bot_id?: string; subtype?: string }> = {}) {
  return {
    type: "message",
    text: "",
    channel: "C123",
    event_id: "evt1",
    ...overrides,
  } as never;
}

describe("dispatcher", () => {
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let sqlite: Database.Database;
  let postMessage: ReturnType<typeof vi.fn>;
  let client: never;

  beforeEach(() => {
    ({ db, sqlite } = setupDb());
    postMessage = vi.fn();
    client = { chat: { postMessage } } as never;
  });

  it("skips unregistered channels", async () => {
    const dispatch = createDispatcher({ db, methods, client });
    await dispatch(makeEvent({ text: "3d6", channel: "C999" }));
    expect(postMessage).not.toHaveBeenCalled();
  });

  it("skips disabled channels", async () => {
    const channelRepo = new ChannelRepository(db);
    channelRepo.upsert("C123", "test", false);
    const dispatch = createDispatcher({ db, methods, client });
    await dispatch(makeEvent({ text: "3d6", channel: "C123" }));
    expect(postMessage).not.toHaveBeenCalled();
  });

  it("executes first matching method", async () => {
    const channelRepo = new ChannelRepository(db);
    channelRepo.upsert("C123", "test", true);
    const methodRepo = new MethodRepository(db);
    methodRepo.seed();

    const dispatch = createDispatcher({ db, methods, client });
    await dispatch(makeEvent({ text: "3d6", channel: "C123" }));
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage.mock.calls[0][0].text).toMatch(/sum:/);
  });

  it("skips disabled methods", async () => {
    const channelRepo = new ChannelRepository(db);
    channelRepo.upsert("C123", "test", true);
    const methodRepo = new MethodRepository(db);
    methodRepo.seed();
    methodRepo.setEnabled("dice", false);

    const dispatch = createDispatcher({ db, methods, client });
    await dispatch(makeEvent({ text: "3d6", channel: "C123" }));
    expect(postMessage).not.toHaveBeenCalled();
  });

  it("skips bot messages", async () => {
    const channelRepo = new ChannelRepository(db);
    channelRepo.upsert("C123", "test", true);
    const methodRepo = new MethodRepository(db);
    methodRepo.seed();

    const dispatch = createDispatcher({ db, methods, client });
    await dispatch(makeEvent({ text: "3d6", channel: "C123", bot_id: "B123" }));
    expect(postMessage).not.toHaveBeenCalled();
  });

  it("deduplicates by event_id", async () => {
    const channelRepo = new ChannelRepository(db);
    channelRepo.upsert("C123", "test", true);
    const methodRepo = new MethodRepository(db);
    methodRepo.seed();

    const dispatch = createDispatcher({ db, methods, client });
    await dispatch(makeEvent({ text: "3d6", channel: "C123", event_id: "evt1" }));
    await dispatch(makeEvent({ text: "3d6", channel: "C123", event_id: "evt1" }));
    expect(postMessage).toHaveBeenCalledTimes(1);
  });
});
