CREATE TABLE `wheel_daily_states` (
	`player_id` bigint NOT NULL,
	`draw_date` varchar(10) NOT NULL,
	`wheel_group_id` int unsigned NOT NULL,
	`free_draw_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `wheel_daily_states_player_id_draw_date_pk` PRIMARY KEY(`player_id`,`draw_date`)
);
--> statement-breakpoint
CREATE TABLE `wheel_draws` (
	`player_id` bigint NOT NULL,
	`request_id` varchar(64) NOT NULL,
	`draw_date` varchar(10) NOT NULL,
	`wheel_group_id` int unsigned NOT NULL,
	`wheel_item_id` int unsigned NOT NULL,
	`slot` tinyint unsigned NOT NULL,
	`mode` varchar(8) NOT NULL,
	`cost` int unsigned NOT NULL,
	`coins_after` bigint unsigned NOT NULL,
	`pity_left_after` int unsigned NOT NULL,
	`result_json` json NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `wheel_draws_player_id_request_id_pk` PRIMARY KEY(`player_id`,`request_id`)
);
--> statement-breakpoint
CREATE TABLE `wheel_player_states` (
	`player_id` bigint NOT NULL,
	`pity_left` int unsigned NOT NULL DEFAULT 10,
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `wheel_player_states_player_id` PRIMARY KEY(`player_id`)
);
--> statement-breakpoint
ALTER TABLE `wheel_daily_states` ADD CONSTRAINT `wheel_daily_states_player_id_players_id_fk` FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `wheel_draws` ADD CONSTRAINT `wheel_draws_player_id_players_id_fk` FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `wheel_player_states` ADD CONSTRAINT `wheel_player_states_player_id_players_id_fk` FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `wheel_draw_date_idx` ON `wheel_draws` (`draw_date`);