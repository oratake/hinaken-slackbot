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
ALTER TABLE chinchiro_history ADD COLUMN jackpot INTEGER;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS chinchiro_omikuji (
	user_id TEXT NOT NULL,
	date TEXT NOT NULL,
	omikuji TEXT NOT NULL,
	redraws INTEGER NOT NULL,
	first_balance INTEGER NOT NULL,
	offering_total INTEGER NOT NULL,
	blessing_left INTEGER NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL,
	PRIMARY KEY (user_id, date)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS chinchiro_jackpot (
	id INTEGER PRIMARY KEY,
	pool INTEGER NOT NULL,
	carry_cents INTEGER NOT NULL,
	last_user_id TEXT,
	last_amount INTEGER,
	last_won_at TEXT,
	updated_at TEXT NOT NULL
);
