import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [
		cloudflareTest({
			config: true,
			miniflare: {
				bindings: {
					TELEGRAM_BOT_TOKEN: "test-token",
					TELEGRAM_WEBHOOK_SECRET: "test-secret",
					OWNER_ID: "42",
				},
			},
		}),
	],
	test: { include: ["test/**/*.test.ts"] },
});
