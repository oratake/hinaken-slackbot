CREATE TABLE IF NOT EXISTS debt_repayments (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT NOT NULL,
	channel_id TEXT NOT NULL,
	amount INTEGER NOT NULL,
	balance_after INTEGER NOT NULL,
	debt_after INTEGER NOT NULL,
	created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS debt_repayments_user ON debt_repayments (user_id, created_at);
