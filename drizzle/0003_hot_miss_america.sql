CREATE TABLE `sidebar_daily_states` (
	`player_id` bigint NOT NULL,
	`claim_date` varchar(10) NOT NULL,
	`entered_at` timestamp,
	`claimed_at` timestamp,
	`reward_coins` int unsigned NOT NULL DEFAULT 0,
	CONSTRAINT `sidebar_daily_states_player_id_claim_date_pk` PRIMARY KEY(`player_id`,`claim_date`)
);
--> statement-breakpoint
ALTER TABLE `sidebar_daily_states` ADD CONSTRAINT `sidebar_daily_states_player_id_players_id_fk` FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `sidebar_daily_claimed_idx` ON `sidebar_daily_states` (`claim_date`,`claimed_at`);