import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import dotenv from "dotenv";

// .env lives at the monorepo root, three levels above packages/db/src/
dotenv.config({ path: path.resolve(import.meta.dirname, "../../../.env") });

const dbPath = process.env.DB_PATH ?? "./slackbot.sqlite";
const backupDir = process.env.BACKUP_DIR ?? "./backups";

// Ensure backup directory exists
if (!fs.existsSync(backupDir)) {
  fs.mkdirSync(backupDir, { recursive: true });
}

// Generate timestamped backup filename
const now = new Date();
const timestamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
const backupPath = path.join(backupDir, `slackbot-${timestamp}.sqlite`);

console.log(`Backing up ${dbPath} to ${backupPath}...`);

// Open source database (readonly)
const src = new Database(dbPath, { readonly: true });

// Perform backup using better-sqlite3's backup method
// The backup method takes a destination path as a string
src.backup(backupPath).then(() => {
  src.close();
  console.log("Backup complete.");
}).catch((err) => {
  console.error("Backup failed:", err);
  process.exit(1);
});