import { DurableObject, env, exports } from "cloudflare:workers";
import { dueReminders, handleButton, handleText, markSent, newState } from "./bot.ts";
import type { Message, State } from "./bot.ts";
import { callTelegram, sendMessage } from "./telegram.ts";

/** The parts of a Telegram update that the bot reads. */
interface Update {
	update_id: number;
	message?: { from?: { id: number }; chat: { type: string }; text?: string };
	callback_query?: { id: string; from: { id: number }; data?: string };
}
interface Stored {
	bot: State;
	lastUpdateId: number;
}

/** Holds the one player's list. A single instance, so messages and reminders can't overwrite each other. */
export class ReminderBot extends DurableObject<Env> {
	private ticking = false;

	private load(): Stored {
		return (
			this.ctx.storage.kv.get<Stored>("state") ?? {
				bot: newState(this.env.TIMEZONE, Date.now()),
				lastUpdateId: 0,
			}
		);
	}

	private save(stored: Stored): void {
		this.ctx.storage.kv.put("state", stored);
	}

	async handleUpdate(update: Update): Promise<void> {
		const { TELEGRAM_BOT_TOKEN: token, OWNER_ID: owner } = this.env;
		const { message, callback_query: press } = update;
		const sender = press?.from.id ?? message?.from?.id;
		if (String(sender) !== owner || (message && message.chat.type !== "private")) {
			return;
		}

		const stored = this.load();
		// Telegram sends an update again if it thinks the first try failed.
		if (update.update_id <= stored.lastUpdateId) {
			return;
		}
		stored.lastUpdateId = update.update_id;
		let replies: Array<Message> = [];
		if (press) {
			replies = handleButton(stored.bot, press.data ?? "", Date.now());
		} else if (message) {
			replies = handleText(stored.bot, message.text ?? "", Date.now());
		}
		this.save(stored);

		if (press) {
			await callTelegram(token, "answerCallbackQuery", { callback_query_id: press.id });
		}
		for (const reply of replies) {
			await sendMessage(token, owner, reply);
		}
	}

	async tick(): Promise<void> {
		// A slow send can outlast the minute between checks.
		if (this.ticking) {
			return;
		}
		this.ticking = true;
		try {
			const stored = this.load();
			// Saved so that a new bot's first weekly nudge has a fixed time.
			this.save(stored);
			for (const { key, message } of dueReminders(stored.bot, Date.now())) {
				if (!(await sendMessage(this.env.TELEGRAM_BOT_TOKEN, this.env.OWNER_ID, message))) {
					continue;
				}
				// Read again: the player may have written while this was being sent.
				const latest = this.load();
				markSent(latest.bot, key, Date.now());
				this.save(latest);
			}
		} finally {
			this.ticking = false;
		}
	}
}

const bot = (): DurableObjectStub<ReminderBot> => exports.ReminderBot.getByName("main");

function secretMatches(given: string | null): boolean {
	const encoder = new TextEncoder();
	const actual = encoder.encode(given ?? "");
	const expected = encoder.encode(env.TELEGRAM_WEBHOOK_SECRET);
	return (
		actual.byteLength === expected.byteLength && crypto.subtle.timingSafeEqual(actual, expected)
	);
}

export default {
	async fetch(request): Promise<Response> {
		if (request.method !== "POST" || new URL(request.url).pathname !== "/telegram") {
			return new Response("Not found", { status: 404 });
		}
		if (!secretMatches(request.headers.get("X-Telegram-Bot-Api-Secret-Token"))) {
			return new Response("Forbidden", { status: 403 });
		}
		let update: Update;
		try {
			update = await request.json<Update>();
		} catch {
			return new Response("Bad request", { status: 400 });
		}
		await bot().handleUpdate(update);
		return new Response("OK");
	},
	async scheduled(): Promise<void> {
		await bot().tick();
	},
} satisfies ExportedHandler<Env>;
