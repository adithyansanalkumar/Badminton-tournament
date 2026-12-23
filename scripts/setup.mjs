// Connects the bot: finds your Telegram ID, deploys to Cloudflare, and points Telegram at it.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmod, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";

const TELEGRAM = process.env.TELEGRAM_API_URL ?? "https://api.telegram.org";
const SECRETS_FILE = ".secrets.json";
const COMMANDS = [
	{ command: "add", description: "Add a tournament" },
	{ command: "list", description: "See your tournaments" },
	{ command: "nudge", description: "Set the weekly BadNet reminder" },
	{ command: "cancel", description: "Stop adding a tournament" },
];
const prompt = createInterface({ input: process.stdin, output: process.stdout });

function say(text) {
	process.stdout.write(`${text}\n`);
}

async function telegram(token, method, body = {}) {
	let answer;
	try {
		const response = await fetch(`${TELEGRAM}/bot${token}/${method}`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});
		answer = await response.json();
	} catch {
		throw new Error("Couldn't reach Telegram. Check your connection and try again.");
	}
	if (!answer.ok) {
		throw new Error(`Telegram refused (${method}): ${answer.description}`);
	}
	return answer.result;
}

async function findOwner(token) {
	let offset = 0;
	for (;;) {
		const updates = await telegram(token, "getUpdates", {
			offset,
			timeout: 30,
			allowed_updates: ["message"],
		});
		for (const { update_id: id, message } of updates) {
			offset = id + 1;
			if (message?.chat.type !== "private") {
				continue;
			}
			const { first_name: name, username } = message.from;
			const answer = await prompt.question(
				`Message from ${name}${username ? ` (@${username})` : ""}. Is that you (y/n)? `,
			);
			if (/^y/i.test(answer.trim())) {
				return String(message.from.id);
			}
		}
	}
}

function deploy() {
	return new Promise((resolve) => {
		const child = spawn("npx", ["cf", "deploy", "--secrets-file", SECRETS_FILE], {
			stdio: "inherit",
			shell: process.platform === "win32",
		});
		child.on("error", () => resolve(false));
		child.on("close", (code) => resolve(code === 0));
	});
}

async function askAddress() {
	for (;;) {
		const answer = await prompt.question("What is the https://….workers.dev address shown above? ");
		const url = URL.parse(answer.trim());
		if (url?.protocol === "https:") {
			return new URL("/telegram", url).href;
		}
		say("That should start with https://");
	}
}

async function main() {
	const token = (await prompt.question("What token did @BotFather give you? ")).trim();
	const { username } = await telegram(token, "getMe");
	// Telegram only hands over messages here while no address is connected.
	await telegram(token, "deleteWebhook");
	say(`\nOpen https://t.me/${username} in Telegram and send it any message. Waiting...`);
	const owner = await findOwner(token);

	const secret = randomBytes(32).toString("base64url");
	const secrets = { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret, OWNER_ID: owner };
	await writeFile(SECRETS_FILE, JSON.stringify(secrets, null, 2), { mode: 0o600 });
	await chmod(SECRETS_FILE, 0o600);

	say("\nDeploying to Cloudflare...");
	if (!(await deploy())) {
		throw new Error("Deploying failed. See the message above, then run this again.");
	}

	await telegram(token, "setWebhook", {
		url: await askAddress(),
		secret_token: secret,
		allowed_updates: ["message", "callback_query"],
		drop_pending_updates: true,
	});
	await telegram(token, "setMyCommands", { commands: COMMANDS });
	await telegram(token, "sendMessage", {
		chat_id: owner,
		text: "I'm connected. Send /add to add your first tournament.",
	});
	say("\nDone. Check Telegram.");
}

try {
	await main();
} catch (error) {
	say(`\n${error.message}`);
	process.exitCode = 1;
} finally {
	prompt.close();
}
