import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "badminton-reminder-bot",
		compatibilityDate: "2026-12-17",
		entrypoint,
		observability: { enabled: true, logs: { enabled: true } },
		exports: { ReminderBot: exports.durableObject({ storage: "sqlite" }) },
		triggers: [triggers.scheduled({ schedule: "* * * * *" })],
		env: {
			TELEGRAM_BOT_TOKEN: bindings.secret(),
			TELEGRAM_WEBHOOK_SECRET: bindings.secret(),
			OWNER_ID: bindings.secret(),
			TIMEZONE: bindings.text("Europe/Paris"),
		},
	},
});
