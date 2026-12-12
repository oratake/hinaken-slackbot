import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@slackbot/db";
import type { DrizzleDB } from "@slackbot/db";

const MIGRATIONS = path.resolve(import.meta.dirname, "../../../../packages/db/src/migrations");

export interface TestDb {
  db: DrizzleDB;
  sqlite: Database.Database;
}

/** テスト用: 本番と同じマイグレーションを流したインメモリ DB。 */
export function setupTestDb(): TestDb {
  const sqlite = new Database(":memory:");
  for (const file of fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    sqlite.exec(fs.readFileSync(path.join(MIGRATIONS, file), "utf8"));
  }
  return { db: drizzle(sqlite, { schema }), sqlite };
}
