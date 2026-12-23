import { reset } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import worker from "../src/index.ts";

interface Call {
	method: string;
	body: { chat_id?: string; text?: string; reply_markup?: { inline_keyboard: Array<unknown> } };
}
let calls: Array<Call>;
let telegramUp: boolean;
let updateId: number;
let logged: Array<string>;

beforeEach(() => {
	calls = [];
	telegramUp = true;
	updateId = 1;
	vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-23T12:00:00Z") });
	logged = [];
	vi.spyOn(console, "error").mockImplementation((...args: Array<unknown>) => {
		logged.push(args.map(String).join(" "));
	});
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		const url = new Request(input).url;
		expect(url).toContain("https://api.telegram.org/bottest-token/");
		calls.push({
			method: url.split("/").at(-1) ?? "",
			body: await new Request(input, init).json<Call["body"]>(),
		});
		return telegramUp ? Response.json({ ok: true }) : Response.json({ ok: false }, { status: 500 });
	});
});
afterEach(async () => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	await reset();
});

const post = (update: unknown, secret = "test-secret"): Promise<Response> =>
	exports.default.fetch("https://bot.example/telegram", {
		method: "POST",
		headers: { "X-Telegram-Bot-Api-Secret-Token": secret },
		body: JSON.stringify(update),
	});
const text = (message: string, from = 42, type = "private") => ({
	update_id: updateId++,
	message: { from: { id: from }, chat: { id: from, type }, text: message },
});
const tick = async (): Promise<void> => {
	await worker.scheduled();
};
const texts = (): Array<unknown> =>
	calls.filter((call) => call.method === "sendMessage").map((call) => call.body.text);

it("answers the owner", async () => {
	expect((await post(text("/list"))).status).toBe(200);
	expect(calls).toHaveLength(1);
	expect(calls[0]?.body).toMatchObject({ chat_id: "42" });
	expect(texts()[0]).toMatch(/nothing on your list/);
});
it("rejects calls without Telegram's secret", async () => {
	expect((await post(text("/list"), "wrong")).status).toBe(403);
	expect(calls).toHaveLength(0);
});
it("serves nothing at other addresses", async () => {
	expect((await exports.default.fetch("https://bot.example/")).status).toBe(404);
});
it("ignores strangers", async () => {
	expect((await post(text("/list", 7))).status).toBe(200);
	expect(calls).toHaveLength(0);
});
it("ignores the owner in a group", async () => {
	await post(text("/list", 42, "group"));
	expect(calls).toHaveLength(0);
});
it("rejects a body that is not JSON", async () => {
	const response = await exports.default.fetch("https://bot.example/telegram", {
		method: "POST",
		headers: { "X-Telegram-Bot-Api-Secret-Token": "test-secret" },
		body: "{",
	});
	expect(response.status).toBe(400);
});
it("handles a repeated delivery once", async () => {
	const update = text("/add Lyon Open");
	await post(update);
	await post(update);
	expect(calls).toHaveLength(1);
});
it("remembers the conversation and sends the reminder once", async () => {
	for (const message of ["/add Lyon Open", "23/12 13:30", "skip", "skip"]) {
		await post(text(message));
	}
	calls = [];
	vi.setSystemTime(Date.parse("2026-12-23T12:20:00Z"));
	await tick();
	await tick();
	expect(texts()).toEqual(["Lyon Open: entries open at 13:30."]);
});
it("tries a reminder again when Telegram was down", async () => {
	for (const message of ["/add Lyon Open", "23/12 13:30", "skip", "skip"]) {
		await post(text(message));
	}
	vi.setSystemTime(Date.parse("2026-12-23T12:20:00Z"));
	telegramUp = false;
	await tick();
	telegramUp = true;
	calls = [];
	await tick();
	expect(texts()).toHaveLength(1);
});
it("handles a button and clears its loading state", async () => {
	for (const message of ["/add Lyon Open", "10/01 19:00", "skip", "skip"]) {
		await post(text(message));
	}
	calls = [];
	await post({
		update_id: updateId++,
		callback_query: { id: "cb", from: { id: 42 }, data: "entered:1" },
	});
	expect(calls.map((call) => call.method).toSorted()).toEqual([
		"answerCallbackQuery",
		"sendMessage",
	]);
	expect(texts()[0]).toMatch(/you're in Lyon Open/);
	expect(calls.find((call) => call.method === "sendMessage")?.body.reply_markup).toEqual({
		inline_keyboard: [[{ text: "Undo", callback_data: "undo:1" }]],
	});
});
it("ignores a stranger's button press", async () => {
	await post({
		update_id: updateId++,
		callback_query: { id: "cb", from: { id: 7 }, data: "entered:1" },
	});
	expect(calls).toHaveLength(0);
});
it("still accepts the message when the reply cannot be sent", async () => {
	telegramUp = false;
	expect((await post(text("/list"))).status).toBe(200);
});
it("never logs the bot token", async () => {
	telegramUp = false;
	await post(text("/list"));
	expect(logged).toEqual(["Telegram sendMessage failed with status 500"]);
});
