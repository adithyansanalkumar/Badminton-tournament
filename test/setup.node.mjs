import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/setup.mjs", import.meta.url));
const TOKEN = "123456:AAexampleexampleexampleexample_token";
const calls = [];
let updates;
let server;
let folder;

before(async () => {
	server = createServer(async (request, response) => {
		let raw = "";
		for await (const chunk of request) {
			raw += chunk;
		}
		const [, bot, method] = request.url.split("/");
		const body = JSON.parse(raw);
		calls.push({ method, body });
		const known = bot === `bot${TOKEN}`;
		const results = {
			getMe: { username: "my_bot" },
			getUpdates: method === "getUpdates" && updates.splice(0, 1),
		};
		response.writeHead(known ? 200 : 401, { "Content-Type": "application/json" });
		response.end(
			JSON.stringify(
				known
					? { ok: true, result: results[method] ?? true }
					: { ok: false, description: "Unauthorized" },
			),
		);
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
});
after(() => server.close());
beforeEach(() => {
	calls.length = 0;
	updates = [
		{
			update_id: 5,
			message: { from: { id: 7, first_name: "Stranger" }, chat: { type: "private" } },
		},
		{
			update_id: 6,
			message: { from: { id: 42, first_name: "Owner", username: "me" }, chat: { type: "private" } },
		},
	];
});

/** Runs setup in an empty folder with a stand-in for the deploy command, answering each prompt in turn. */
async function run(answers, deployExit = 0) {
	folder = await mkdtemp(join(tmpdir(), "setup-"));
	await writeFile(join(folder, "npx"), `#!/bin/sh\necho "$@" > deployed\nexit ${deployExit}\n`);
	await chmod(join(folder, "npx"), 0o755);
	const child = spawn(process.execPath, [script], {
		cwd: folder,
		env: {
			...process.env,
			PATH: folder + delimiter + process.env.PATH,
			TELEGRAM_API_URL: `http://127.0.0.1:${server.address().port}`,
		},
	});
	const timer = setTimeout(() => child.kill(), 10_000);
	let output = "";
	let answered = 0;
	const read = (chunk) => {
		output += chunk;
		while (answered < answers.length && output.split("? ").length - 1 > answered) {
			child.stdin.write(`${answers[answered++]}\n`);
		}
	};
	child.stdout.on("data", read);
	child.stderr.on("data", read);
	const [code] = await once(child, "close");
	clearTimeout(timer);
	return { code, output };
}

test("finds the owner, deploys, and connects the bot", async () => {
	const { code, output } = await run([TOKEN, "n", "y", "https://bot.me.workers.dev/"]);
	assert.equal(code, 0, output);
	const secrets = JSON.parse(await readFile(join(folder, ".secrets.json"), "utf8"));
	assert.equal(secrets.TELEGRAM_BOT_TOKEN, TOKEN);
	assert.equal(secrets.OWNER_ID, "42");
	assert.match(secrets.TELEGRAM_WEBHOOK_SECRET, /^[\w-]{32,}$/);
	assert.equal((await stat(join(folder, ".secrets.json"))).mode & 0o777, 0o600);
	assert.match(
		await readFile(join(folder, "deployed"), "utf8"),
		/cf deploy --secrets-file \.secrets\.json/,
	);
	const hook = calls.find((call) => call.method === "setWebhook").body;
	assert.equal(hook.url, "https://bot.me.workers.dev/telegram");
	assert.equal(hook.secret_token, secrets.TELEGRAM_WEBHOOK_SECRET);
	assert.deepEqual(hook.allowed_updates, ["message", "callback_query"]);
	assert.equal(calls.find((call) => call.method === "sendMessage").body.chat_id, "42");
	assert.ok(calls.some((call) => call.method === "setMyCommands"));
	await rm(folder, { recursive: true });
});

test("stops with a clear message when the token is wrong", async () => {
	const { code, output } = await run(["999:wrong"]);
	assert.equal(code, 1);
	assert.match(output, /Telegram.*Unauthorized/);
	assert.doesNotMatch(output, /999:wrong/);
	await rm(folder, { recursive: true });
});

test("does not connect the bot when deploying fails", async () => {
	const { code, output } = await run([TOKEN, "n", "y"], 1);
	assert.equal(code, 1);
	assert.match(output, /Deploying failed/);
	assert.ok(!calls.some((call) => call.method === "setWebhook"));
	await rm(folder, { recursive: true });
});
