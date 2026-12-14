DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS discord_integration;
DROP TABLE IF EXISTS groups;
DROP TABLE IF EXISTS transactions;

/* The users that are on the platform */
CREATE TABLE IF NOT EXISTS `users`
(
	`user_id`      VARCHAR(36)  NOT NULL,
	`display_name` VARCHAR(255) NOT NULL, /* display_name are NOT unique */
	`password`     CHAR(60)              DEFAULT NULL, /* Null if the account was created on discord */
	`created_at`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`groups`       JSON         NOT NULL DEFAULT '{}',
	/*{
	   name : VARCHAR(255) {
	   		group_id : VARCHAR(36)
	   }
	} */
	PRIMARY KEY (`user_id`)
);

/* Used to find a user_id from a discord user_id */
CREATE TABLE IF NOT EXISTS `discord_integration`
(
	`discord_user_id`  INTEGER     NOT NULL,
	`user_id`          VARCHAR(36) NOT NULL,
	`default_group_id` VARCHAR(36), /* Makes it simpler to use slash commands */
	PRIMARY KEY (`discord_user_id`)
);

/* Contains the groups a user can be in. Each group stores the score for its registered users */
CREATE TABLE IF NOT EXISTS `groups`
(
	`group_id`       VARCHAR(36)  NOT NULL,
	`group_name`     VARCHAR(255) NOT NULL,
	`group_password` CHAR(60)     NOT NULL, /* Prevent randoms from joining your group */
	`scores`         JSON         NOT NULL, /* Acts as a list of all users and their scores */
	/*{
		user_id : VARCHAR(36) {
	  		score : INT
	  }
	}*/
	PRIMARY KEY (`group_id`)
);

/* Contains all of the (normal) transactions which affect the score of a user within a group */
CREATE TABLE IF NOT EXISTS `transactions`
(
	`transaction_id` VARCHAR(36)  NOT NULL,
	`group_id`       VARCHAR(36)  NOT NULL,
	`user_id`        VARCHAR(36)  NOT NULL,
	`author_id`      VARCHAR(36)  NOT NULL,
	`reason`         VARCHAR(255) NOT NULL DEFAULT '',
	`amount`         INT          NOT NULL,
	`date`           DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
	PRIMARY KEY (`transaction_id`)
);
