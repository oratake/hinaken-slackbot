CREATE TABLE IF NOT EXISTS blackjack_games (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT NOT NULL,
	channel_id TEXT NOT NULL,
	message_ts TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL,
	shoe TEXT NOT NULL,
	dealer_cards TEXT NOT NULL,
	hands TEXT NOT NULL,
	active_hand INTEGER NOT NULL DEFAULT 0,
	seq INTEGER NOT NULL DEFAULT 0,
	total_bet INTEGER NOT NULL,
	payout INTEGER,
	delta INTEGER,
	balance_after INTEGER,
	granted INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS blackjack_games_one_playing_per_user ON blackjack_games (user_id) WHERE status = 'playing';
