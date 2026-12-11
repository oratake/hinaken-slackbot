CREATE TABLE IF NOT EXISTS user_profiles (
	user_id TEXT PRIMARY KEY,
	birthday TEXT,
	fortune_name TEXT,
	updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS fortune_results (
	user_id TEXT NOT NULL,
	date TEXT NOT NULL,
	kind TEXT NOT NULL,
	facts TEXT NOT NULL,
	text TEXT NOT NULL,
	source TEXT NOT NULL,
	created_at TEXT NOT NULL,
	PRIMARY KEY (user_id, date, kind)
);
--> statement-breakpoint
ALTER TABLE chinchiro_history ADD COLUMN omikuji TEXT;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS chinchiro_omikuji (
	user_id TEXT NOT NULL,
	date TEXT NOT NULL,
	omikuji TEXT NOT NULL,
	redraws INTEGER NOT NULL,
	first_balance INTEGER NOT NULL,
	offering_total INTEGER NOT NULL,
	updated_at TEXT NOT NULL,
	PRIMARY KEY (user_id, date)
);
