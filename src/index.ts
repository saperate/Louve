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
		let { display_name, password, discord_user_id } = await c.req.json();
		if (display_name == undefined || !name_pattern.test(display_name)) {
			return c.json({ error: `Failed to create user` }, 400);
		}

		//Here we already add the quotes so that the hashed can literally be NULL if there is nothing or '[hashed]' if there is
		let hashed_password = password != undefined ? '\'' + await bcrypt.hash(password, 10) + '\'' : 'NULL';
		let uuid = uuidv7();

		const user_insert = c.env.DB.prepare(
			`INSERT INTO users (user_id, display_name, password)
	   VALUES (\'${uuid}\', \'${display_name}\', \`\`)`).bind(1, hashed_password);
		await user_insert.run();

		if (discord_user_id != undefined) {
			const insert_user_discord = c.env.DB.prepare(`INSERT INTO discord_integration (discord_user_id, user_id)
						   VALUES (${discord_user_id}, ${uuid})`);
			await insert_user_discord.run();
		}
		return c.json({ user_id: uuid }, 200);
	} catch (err) {
		return c.json({ error: `Failed to create user` }, 500);
	}
});

// Creates a group using a group_name, group_password and user_id and returns its group_id
app.post('/api/create_group', async (c) => {
	try {
		let { group_name, group_password, user_id } = await c.req.json();
		if (group_name == undefined || group_password == undefined || user_id == undefined || !name_pattern.test(group_name) || !id_pattern.test(user_id)) {
			return c.json({ error: `Failed to create group` }, 400);
		}

		const user_query = c.env.DB.prepare(`SELECT groups
										 FROM users
										 WHERE user_id = \'${user_id}\' LIMIT 1`);
		const { results } = await user_query.run();
		const groups = JSON.parse(results[0].groups);

		if (groups == undefined || group_name in groups) {
			return c.json({ error: `Failed to create group 2` }, 400);
		}

		let hashed_password = await bcrypt.hash(group_password, 10);
		let uuid = uuidv7();
		let score = `{ \"${user_id}\": \"0\" }`;
		groups[group_name] = uuid;
		console.log(hashed_password)

		const group_insert = c.env.DB.prepare(
			`INSERT INTO groups(group_id, group_name, group_password, scores) VALUES (\?1, \?2, \?3, \?4)`)
			.bind(uuid, group_name, hashed_password, score);
		console.log(group_insert)
		await group_insert.run();

		const user_update = c.env.DB.prepare(
			`UPDATE users SET groups = \?1 WHERE user_id = \?2`
		).bind(JSON.stringify(groups), user_id);
		await user_update.run();

		return c.json({ group_id: uuid }, 200);
	} catch (err) {
		return c.json({ error: `Failed to create group` }, 500);
	}
});

// Adds a user to a group using the group_id, group_password and the user_id
// Throws an error if the user is already part of a group of the same name, or if the group does not exist
app.post('/api/add_user_to_group', async (c) => {
	return c.text('/api/all endpoint');
});

// kicks a user from a group using the group_id and the user_id
app.post('/api/kick_user_from_group', async (c) => {
	return c.text('/api/all endpoint');
});

// Creates a transaction and updates the relevant group using the group_id
// user_id (the one whose score will change), author_id, reason (optional) and the amount
app.post('/api/create_transaction', async (c) => {
	return c.text('/api/all endpoint');
});

// Links a user to a discord user_id with a user_id and a discord user_id. Useful if it was not previously done by create_user
app.post('/api/discord/link_user', async (c) => {
	return c.text('/api/all endpoint');
});

app.get('/api/discord/get_id', async (c) => {
	return c.text('/api/all endpoint');
});

// Sets the default group for a user on discord using the discord_id and the group_id
app.post('/api/discord/set_user_default_group', async (c) => {
	return c.text('/api/all endpoint');
});

// Returns the score a user has within a certain group with the group_id (or group_name) and the user_id
app.get('/api/user_score', async (c) => {
	return c.text('/api/all endpoint');
});

// Returns all the groups the user is a part of using the user_id
app.get('/api/user_groups', async (c) => {
	return c.text('/api/all endpoint');
});

// Returns the last N transactions done on a group to a specific user using the length (N), group_id and user_id
app.post('/api/get_user_transactions', async (c) => {
	return c.text('/api/all endpoint');
});

// Returns the last N transactions done on a group using the length (N), group_id and user_id
app.post('/api/get_group_transactions', async (c) => {
	return c.text('/api/all endpoint');
});

//TODO reset group password endpoint
//TODO reset password endpoint
//TODO convert everything to binds

export default app;
