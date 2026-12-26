import { defineConfig } from '@playwright/test';
import { loadEnv } from 'vite';

// Real-provider AI live run (P3 exit criterion). Needs AI_API_KEY (see
// docs/development/ai-live-run.md). Tests skip cleanly when the key is empty.
// Uses its own port so a normal dev server on 4173 can stay running.

// Load AI_* values from .env / .env.local into this process too, so the tests
// see the key and the dev server gets the same values. Real env wins.
const fileEnv = loadEnv('development', process.cwd(), 'AI_');
for (const [key, value] of Object.entries(fileEnv)) {
	if (process.env[key] === undefined || process.env[key] === '') process.env[key] = value;
}

export default defineConfig({
	testDir: './tests/live',
	timeout: 330_000,
	expect: { timeout: 20_000 },
	fullyParallel: false,
	workers: 1,
	reporter: [['list']],
	use: {
		baseURL: 'http://127.0.0.1:4174',
		channel: process.env.PW_CHANNEL ?? 'msedge',
		headless: process.env.PW_HEADLESS !== '0',
		viewport: { width: 1440, height: 1000 },
		launchOptions: {
			args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
		}
	},
	webServer: {
		command: 'bun run dev -- --host 127.0.0.1 --port 4174',
		url: 'http://127.0.0.1:4174',
		reuseExistingServer: false,
		timeout: 90_000,
		env: {
			...process.env,
			AI_API_KEY: process.env.AI_API_KEY ?? '',
			...(process.env.AI_BASE_URL ? { AI_BASE_URL: process.env.AI_BASE_URL } : {}),
			...(process.env.AI_MODEL ? { AI_MODEL: process.env.AI_MODEL } : {})
		}
	}
});
