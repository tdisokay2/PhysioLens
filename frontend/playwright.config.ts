import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
	testDir: "./e2e",
	timeout: 60_000,
	workers: 1,
	use: {
		baseURL: "http://127.0.0.1:3104",
		trace: "retain-on-failure",
		...devices["Desktop Chrome"],
	},
	webServer: [
		{
			command: "node e2e/backend.mjs",
			url: "http://127.0.0.1:8104/health",
			timeout: 60_000,
		},
		{
			command: "npm run dev -- --hostname 127.0.0.1 --port 3104",
			url: "http://127.0.0.1:3104",
			env: {
				PHYSIOLENS_BACKEND_URL: "http://127.0.0.1:8104",
				NEXT_TELEMETRY_DISABLED: "1",
			},
			timeout: 120_000,
		},
	],
});
