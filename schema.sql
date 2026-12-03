/* The users that are on the platform */
CREATE TABLE IF NOT EXISTS `users`
(
	`user_id`    INT AUTO_INCREMENT NOT NULL,
	`username`   VARCHAR(255)       NOT NULL,
	`password`   VARCHAR(32)                 DEFAULT NULL, /* Null if the account was created on discord */
	`created_at` DATETIME           NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`groups`     JSON               NOT NULL DEFAULT '{}',
	/*{
	   name : VARCHAR(255) {
	   		group_id : INT
	   }
	} */
	PRIMARY KEY (`user_id`)
);

/* Used to find a user_id from a discord user_id */
CREATE TABLE IF NOT EXISTS `discord_integration`
(
	`discord_user_id` INT NOT NULL,
	`user_id`         INT NOT NULL,
	`default_group`   INT, /* Makes it simpler to use slash commands */
	PRIMARY KEY (`discord_user_id`)
);

/* Contains the groups a user can be in. Each group stores the score for its registered users */
CREATE TABLE IF NOT EXISTS `groups`
(
	`group_id`   INT          NOT NULL,
	`group_name` VARCHAR(255) NOT NULL,
	`scores`     JSON         NOT NULL,
	/*{
		user_id : INT {
	  		score : INT
	  }
	}*/
	PRIMARY KEY (`group_id`)
);

DROP TABLE `transactions`;
/* Contains all of the (normal) transactions which affect the score of a user within a group */
CREATE TABLE IF NOT EXISTS `transactions`
(
	`transaction_id` BIGINT AUTO_INCREMENT NOT NULL,
	`group_id`       INT                   NOT NULL,
	`user_id`        INT                   NOT NULL,
	`author_id`      INT                   NOT NULL,
	`reason`         VARCHAR(255)          NOT NULL DEFAULT '',
	`amount`         INT                   NOT NULL,
	`date`           DATETIME              NOT NULL DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY (`transaction_id`)
);
