CREATE TABLE IF NOT EXISTS chinchiro_history (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT NOT NULL,
	channel_id TEXT NOT NULL,
	bet INTEGER NOT NULL,
	dealer_rolls TEXT NOT NULL,
	dealer_hand TEXT NOT NULL,
	player_rolls TEXT NOT NULL,
	player_hand TEXT NOT NULL,
	outcome TEXT NOT NULL,
	delta INTEGER NOT NULL,
	balance_after INTEGER NOT NULL,
	created_at TEXT NOT NULL
);