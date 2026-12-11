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
