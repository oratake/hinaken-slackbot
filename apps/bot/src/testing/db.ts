import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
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
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS });
  return { db, sqlite };
}
