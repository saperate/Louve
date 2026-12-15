import { Hono } from 'hono';
import { bearerAuth } from 'hono/bearer-auth';
import { logger } from 'hono/logger';
import { prettyJSON } from 'hono/pretty-json';
import { JSONObject } from 'hono/dist/types/utils/types';
import { v7 as uuidv7 } from 'uuid';

type Bindings = {
	DB: D1Database;
	API_KEY: string;
};

const app = new Hono<{ Bindings: Bindings }>();
const bcrypt = require('bcryptjs');
const name_pattern = /[A-z0-9 _-]*/;
const id_pattern = /[A-z0-9-]*/;

app.use('*', prettyJSON(), logger(), async (c, next) => {
	const auth = bearerAuth({ token: c.env.API_KEY });
	//TODO if there is no api key, check if we can use a password for the specific account instead
	return auth(c, next);
});
// Creates a user using a username, password (optional, will be hashed) and discord user id (optional) returns the user_id
app.post('/api/create_user', async (c) => {
	try {
		let { display_name, password, discord_id } = await c.req.json();
		if (display_name == undefined || !name_pattern.test(display_name)) {
			return c.json({ error: `Failed to create user : bad arguments` }, 400);
		}

		//Here we already add the quotes so that the hashed can literally be NULL if there is nothing or '[hashed]' if there is
		let hashed_password = password != undefined ? '\'' + await bcrypt.hash(password, 10) + '\'' : 'NULL';
		let uuid = uuidv7();

		const user_insert = c.env.DB.prepare(
			`INSERT INTO users (user_id, display_name, password)
	   VALUES (\?1, \?2, \?3)`).bind(uuid, display_name, hashed_password);
		await user_insert.run();

		if (discord_id != undefined) {
			const insert_user_discord = c.env.DB.prepare(`INSERT INTO discord_integration (discord_user_id, user_id, default_group_id)
						   VALUES (\?1, \?2, NULL)`).bind(discord_id, uuid);
			await insert_user_discord.run();
		}
		return c.json({ user_id: uuid }, 200);
	} catch (err) {
		return c.json({ error: `Failed to create user : ${err}` }, 500);
	}
});

// Creates a group using a group_name, group_password and user_id and returns its group_id
app.post('/api/create_group', async (c) => {
	try {
		let { group_name, group_password, author_id } = await c.req.json();
		if (group_name == undefined || group_password == undefined  || !id_pattern.test(group_name) || !id_pattern.test(author_id)) {
			return c.json({ error: `Failed to create group` }, 400);
		}

		const user_query = c.env.DB.prepare(`SELECT groups
										 FROM users
										 WHERE user_id = \'${author_id}\' LIMIT 1`);
		const { results } = await user_query.run();
		const groups = JSON.parse(results[0].groups);

		if (groups == undefined || group_name in groups) {
			return c.json({ error: `Failed to create group` }, 400);
		}

		let hashed_password = await bcrypt.hash(group_password, 10);
		let uuid = uuidv7();
		let score = `{ \"${author_id}\": \"0\" }`;
		groups[group_name] = uuid;

		const group_insert = c.env.DB.prepare(
			`INSERT INTO groups(group_id, group_name, group_password, scores) VALUES (\?1, \?2, \?3, \?4)`)
			.bind(uuid, group_name, hashed_password, score);
		await group_insert.run();

		const user_update = c.env.DB.prepare(
			`UPDATE users SET groups = \?1 WHERE user_id = \?2`
		).bind(JSON.stringify(groups), author_id);
		await user_update.run();

		return c.json({ group_id: uuid }, 200);
	} catch (err) {
		return c.json({ error: `Failed to create group ${err}` }, 500);
	}
});

// Adds a user to a group using the group_id, group_password and the user_id
// Throws an error if the user is already part of a group of the same name, or if the group does not exist
// the user should be the same as the author
app.post('/api/add_user_to_group', async (c) => {
	try {
		let { group_id, group_password, user_id, author_id } = await c.req.json();
		if (group_id == undefined || group_password == undefined || user_id == undefined || user_id != author_id || !id_pattern.test(group_id) || !id_pattern.test(user_id)) {
			return c.json({ error: `Failed to add user to group : invalid parameters` }, 400);
		}

		const group_query = c.env.DB.prepare(`SELECT * FROM groups WHERE group_id = \?1`).bind(group_id);
		let group = (await group_query.run()).results[0];

		if(group == undefined){
			return c.json({ error: `Failed to add user to group : group does not exist` }, 400);
		}

		const user_query = c.env.DB.prepare(`SELECT groups FROM users WHERE user_id = \? LIMIT 1`).bind(user_id);
		let user_groups = (await user_query.run()).results[0];
		user_groups = JSON.parse(user_groups.groups)

		if (user_groups == undefined || group.group_name in user_groups) {
			return c.json({ error: `Failed to add user to group : user is non existent or already in group` }, 400);
		}

		if (!await bcrypt.compare(group_password, group.group_password)){
			return c.json({ error: `Failed to add user to group` }, 400);
		}
		let new_score = JSON.parse(group.scores);
		new_score[user_id] = 0
		user_groups[group.group_name] = group.group_id;

		const group_update = c.env.DB.prepare(
			`UPDATE groups SET scores = \?1 WHERE group_id = \?2`)
			.bind(JSON.stringify(new_score), group.group_id);
		await group_update.run();

		const user_update = c.env.DB.prepare(`UPDATE users SET groups = \?1 WHERE user_id = \?2`)
			.bind(JSON.stringify(user_groups), user_id);
		await user_update.run();

		return c.json({ group_name: group.group_name }, 200);
	} catch (err) {
		return c.json({ error: `Failed to add user to group` }, 500);
	}
});

// kicks a user from a group using the group_id, group_password and the user_id
app.post('/api/kick_user_from_group', async (c) => {
	try {
		let { group_id, group_password, user_id, author_id } = await c.req.json();
		if (group_id == undefined || group_password == undefined || user_id == undefined || author_id == undefined || !id_pattern.test(author_id) || !id_pattern.test(group_id) || !id_pattern.test(user_id)) {
			return c.json({ error: `Failed to kick user from group` }, 400);
		}

		const group_query = c.env.DB.prepare(`SELECT * FROM groups WHERE group_id = \?1`)
			.bind(group_id);
		let group = (await group_query.run()).results[0];

		if(group == undefined){
			return c.json({ error: `Failed to kick user from group : group does not exist` }, 400);
		}

		const user_query = c.env.DB.prepare(`SELECT groups FROM users WHERE user_id = \? LIMIT 1`).bind(user_id);
		let user_groups = (await user_query.run()).results[0];
		user_groups = JSON.parse(user_groups.groups)

		if (user_groups == undefined || !(group.group_name in user_groups)) {
			return c.json({ error: `Failed to kick user from group : user is non existent or not in group` }, 400);
		}

		if (!await bcrypt.compare(group_password, group.group_password)){
			return c.json({ error: `Failed to kick user from group` }, 400);
		}
		let new_score = JSON.parse(group.scores)
		if(!(author_id in new_score)){
			return c.json({ error: `Failed to kick user from group` }, 400);
		}
		delete new_score[user_id]
		delete user_groups[group.group_name]

		if(Object.keys(new_score).length == 0){ // If the group is now empty, delete it
			const group_update = c.env.DB.prepare(
				`DELETE from groups where group_id = \?1`)
				.bind(group.group_id);
			await group_update.run();
		}else {
			const group_update = c.env.DB.prepare(
				`UPDATE groups SET scores = \?1 WHERE group_id = \?2`)
				.bind(JSON.stringify(new_score), group.group_id);
			await group_update.run();
		}

		const user_update = c.env.DB.prepare(`UPDATE users SET groups = \?1 WHERE user_id = \?2`)
			.bind(JSON.stringify(user_groups), user_id);
		await user_update.run();

		return c.json({ group_name: group.group_name }, 200);
	} catch (err) {
		console.log(err)
		return c.json({ error: `Failed to kick user from group ${err}` }, 500);
	}
});

// Creates a transaction and updates the relevant group using the group_id
// user_id (the one whose score will change), author_id, reason (optional) and the amount
app.post('/api/create_transaction', async (c) => {
	try {
		let { group_id, user_id, author_id, reason, amount } = await c.req.json();
		if (group_id == undefined || author_id == undefined || user_id == undefined || !id_pattern.test(group_id) || !id_pattern.test(user_id) || !id_pattern.test(author_id) || isNaN(amount)) {
			return c.json({ error: `Failed to create transaction` }, 400);
		}

		const group_query = c.env.DB.prepare(`SELECT * FROM groups WHERE group_id = \?1`).bind(group_id);
		let group = (await group_query.run()).results[0];

		if(group == undefined){
			return c.json({ error: `Failed to create transaction` }, 400);
		}

		const user_query = c.env.DB.prepare(
			`SELECT groups FROM users WHERE user_id = \? LIMIT 1`).bind(user_id);
		let user_groups = (await user_query.run()).results[0];
		user_groups = JSON.parse(user_groups.groups)

		if (user_groups == undefined) {
			return c.json({ error: `Failed to create transaction : user is non existent or not in group` }, 400);
		}

		let new_score = JSON.parse(group.scores)
		if(!(author_id in new_score)){
			return c.json({ error: `Failed to create transaction` }, 400);
		}
		new_score[user_id] = Number(new_score[user_id]) + amount
		let uuid = uuidv7();

		const group_update = c.env.DB.prepare(
			`UPDATE groups SET scores = \?1 WHERE group_id = \?2`)
			.bind(JSON.stringify(new_score), group.group_id);
		await group_update.run();

		const create_transaction = c.env.DB.prepare(`INSERT INTO
    transactions(transaction_id, group_id, user_id, author_id, reason, amount) VALUES (\?1, \?2, \?3, \?4, \?5, \?6)`)
			.bind(uuid, group_id, user_id, author_id, reason == undefined ? "" : reason, amount);
		await create_transaction.run();

		return c.json({ transaction_id: uuid, new_score: new_score[user_id], group_name: group.group_name }, 200);
	} catch (err) {
		console.log(err)
		return c.json({ error: `Failed to create transaction: ${err}` }, 500);
	}
});

// Returns the last N transactions done on a group to a specific user using the amount (N), group_id and user_id
app.post('/api/get_user_transactions', async (c) => {
	try {
		let { group_id, user_id, amount, author_id } = await c.req.json();
		if (group_id == undefined || user_id == undefined || author_id == undefined || !id_pattern.test(author_id) || !id_pattern.test(group_id) || !id_pattern.test(user_id) || isNaN(amount)) {
			return c.json({ error: `Failed to fetch transactions` }, 400);
		}

		const group_query = c.env.DB.prepare(`SELECT * FROM groups WHERE group_id = \?1`).bind(group_id);
		let group = (await group_query.run()).results[0];

		// Check that the group exists and that the author is authorized to see that data (is in group)
		if(group == undefined || !(author_id in JSON.parse(group.scores))){
			return c.json({ error: `Failed to fetch transactions` }, 400);
		}

		const transaction_query = c.env.DB.prepare(`SELECT * FROM transactions
         WHERE group_id = \?1 AND user_id =\?2 ORDER BY date desc LIMIT \?3`)
			.bind(group_id, user_id, amount);
		let transactions = (await transaction_query.run()).results;

		return c.json({"length" : transactions.length, "transactions" : transactions }, 200);
	} catch (err) {
		return c.json({ error: `Failed to fetch transaction` }, 500);
	}
});

// Returns the last N transactions done on a group using the length (N), group_id
app.post('/api/get_group_transactions', async (c) => {
	try {
		let { group_id, amount, author_id } = await c.req.json();
		if (group_id == undefined || !id_pattern.test(group_id) || isNaN(amount) || author_id == undefined || !id_pattern.test(author_id)) {
			return c.json({ error: `Failed to fetch transactions` }, 400);
		}

		const group_query = c.env.DB.prepare(`SELECT * FROM groups WHERE group_id = \?1`).bind(group_id);
		let group = (await group_query.run()).results[0];

		// Check that the group exists and that the author is authorized to see that data (is in group)
		if(group == undefined || !(author_id in JSON.parse(group.scores))){
			return c.json({ error: `Failed to fetch transactions` }, 400);
		}

		const transaction_query = c.env.DB.prepare(`SELECT * FROM transactions
         WHERE group_id = \?1 ORDER BY date desc LIMIT \?2`)
			.bind(group_id, amount);
		let transactions = (await transaction_query.run()).results;

		return c.json({"length" : transactions.length, "transactions" : transactions, "group_name" : group.group_name }, 200);
	} catch (err) {
		return c.json({ error: `Failed to fetch transaction` }, 500);
	}
});

// Returns the score a user has within a certain group with the group_id and the user_id
app.post('/api/get_user_score', async (c) => {
	try {
		let { group_id, user_id, author_id } = await c.req.json();
		if (group_id == undefined || user_id == undefined || !id_pattern.test(group_id) || !id_pattern.test(user_id) || author_id == undefined || !id_pattern.test(author_id)) {
			return c.json({ error: `Failed to get user score` }, 400);
		}

		const group_query = c.env.DB.prepare(`SELECT * FROM groups
         WHERE group_id = \?1`)
			.bind(group_id);
		let group = (await group_query.run()).results[0];
		if(group == undefined){
			return c.json({ error: `Failed to get user score` }, 400);
		}
		let scores = JSON.parse(group.scores)
		if(scores[user_id] == undefined || !(author_id in scores)){
			return c.json({ error: `Failed to get user score` }, 400);
		}

		return c.json({"score" : scores[user_id] }, 200);
	} catch (err) {
		return c.json({ error: `Failed to get user score` }, 500);
	}
});

// Returns a group's information using the group_id
app.post('/api/get_group_info', async (c) => {
	try {
		let { group_id, author_id } = await c.req.json();
		if (group_id == undefined || !id_pattern.test(group_id) || author_id == undefined || !id_pattern.test(author_id)) {
			return c.json({ error: `Failed to get group info` }, 400);
		}

		const group_query = c.env.DB.prepare(`SELECT * FROM groups WHERE group_id = \?1`)
			.bind(group_id);
		let group = (await group_query.run()).results[0];
		if(group == undefined){
			return c.json({ error: `Failed to get group info` }, 400);
		}
		let scores = JSON.parse(group.scores)
		if(!(author_id in scores)){
			return c.json({ error: `Failed to get group info` }, 400);
		}
		delete group.group_password

		return c.json({"group" : group }, 200);
	} catch (err) {
		return c.json({ error: `Failed to get group info` }, 500);
	}
});

// Returns a user's information (excluding scores) using the user_id
app.post('/api/get_user_info', async (c) => {
	try {
		let { user_id, author_id } = await c.req.json();
		if (user_id == undefined || !id_pattern.test(user_id) || user_id != author_id) {
			return c.json({ error: `Failed to get user info` }, 400);
		}

		const user_query = c.env.DB.prepare(`SELECT * FROM users WHERE user_id = \?1`)
			.bind(user_id);
		let user = (await user_query.run()).results[0];
		if(user == undefined){
			return c.json({ error: `Failed to get user info` }, 400);
		}
		delete user.password

		return c.json({"user" : user }, 200);
	} catch (err) {
		return c.json({ error: `Failed to get user info` }, 500);
	}
});

// Links a user to a discord user_id with a user_id and a discord user_id. Useful if it was not previously done by create_user
app.post('/api/discord/link_user', async (c) => {
	try {
		let { user_id, discord_id, author_id } = await c.req.json();
		if (user_id == undefined || !id_pattern.test(user_id) || isNaN(discord_id) || user_id != author_id) {
			return c.json({ error: `Failed to link user to discord account` }, 400);
		}

		const link_check_query = c.env.DB.prepare(`SELECT * FROM discord_integration WHERE user_id = \?1`)
			.bind(user_id);
		let link = (await link_check_query.run()).results[0];
		if(link != undefined){
			return c.json({ error: `Failed to link user to discord account : user is already linked` }, 400);
		}
		const link_query = c.env.DB.prepare(`INSERT INTO discord_integration(discord_user_id, user_id) VALUES (\?1, \?2)`)
			.bind(discord_id, user_id)
		await link_query.run()

		return c.json({}, 200);
	} catch (err) {
		return c.json({ error: `Failed to link user to discord account` }, 500);
	}
});

// Returns the user_id and default group_id using the discord_id
app.post('/api/discord/get_link_user_info', async (c) => {
	try {
		let { discord_id } = await c.req.json();
		if (isNaN(discord_id)) {
			return c.json({ error: `Failed to get user info from discord_id : discord_id is not a number` }, 400);
		}

		const link_query = c.env.DB.prepare(`SELECT * FROM discord_integration WHERE discord_user_id = \?1`)
			.bind(discord_id);
		let link = (await link_query.run()).results[0];
		if(link == undefined){
			return c.json({ error: `Failed to get user info from discord_id : user does not exist` }, 400);
		}

		return c.json(link, 200);
	} catch (err) {
		return c.json({ error: `Failed to get user info from discord_id` }, 500);
	}
});

// Sets the default group for a user on discord using the discord_id and the group_id
app.post('/api/discord/set_user_default_group', async (c) => {
	try {
		let { discord_id, group_id, author_id } = await c.req.json();
		if (!id_pattern.test(group_id) || isNaN(discord_id)) {
			return c.json({ error: `Failed to set user default group` }, 400);
		}

		const link_query = c.env.DB.prepare(
			`UPDATE discord_integration SET default_group_id = \?1 WHERE discord_user_id = \?2 AND user_id = \?3`)
			.bind(group_id == undefined ? null : group_id, discord_id, author_id);
		await link_query.run()

		return c.json({}, 200);
	} catch (err) {
		return c.json({ error: `Failed to set user default group ${err}` }, 500);
	}
});

//TODO reset group password endpoint
//TODO reset password endpoint

export default app;
