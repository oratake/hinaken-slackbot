CREATE TABLE `chinchiro_replays` (
	`source_id` integer PRIMARY KEY NOT NULL,
	`game_id` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `chinchiro_rewards` (
	`user_id` text NOT NULL,
	`date` text NOT NULL,
	`channel_id` text NOT NULL,
	`amount` integer NOT NULL,
	`boxes` text NOT NULL,
	`balance_after` integer NOT NULL,
	PRIMARY KEY(`user_id`, `date`)
);
--> statement-breakpoint
CREATE TABLE `chinchiro_state` (
	`key` text PRIMARY KEY NOT NULL,
	`state` text NOT NULL
);
