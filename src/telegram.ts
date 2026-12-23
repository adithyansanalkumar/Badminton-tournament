import type { Message } from "./bot.ts";

const TIMEOUT_MS = 10_000;

/** Calls Telegram and says whether it worked. Never logs the URL, which holds the bot token. */
export async function callTelegram(token: string, method: string, body: unknown): Promise<boolean> {
	try {
		const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (!response.ok) {
			console.error(`Telegram ${method} failed with status ${response.status}`);
		}
		await response.body?.cancel();
		return response.ok;
	} catch (error) {
		console.error(
			`Telegram ${method} failed: ${error instanceof Error ? error.name : "unknown error"}`,
		);
		return false;
	}
}

export function sendMessage(
	token: string,
	chatId: string,
	{ text, buttons }: Message,
): Promise<boolean> {
	return callTelegram(token, "sendMessage", {
		chat_id: chatId,
		text,
		link_preview_options: { is_disabled: true },
		...(buttons && {
			reply_markup: {
				inline_keyboard: buttons.map((row) =>
					row.map((button) =>
						"url" in button ? button : { text: button.text, callback_data: button.data },
					),
				),
			},
		}),
	});
}
