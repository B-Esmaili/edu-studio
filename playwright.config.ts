import { defineConfig } from '@playwright/test';

// Visual and browser integration tests (TEST-001/TEST-002, docs section 21.1).
// Uses the installed Microsoft Edge (Chromium) with software WebGL so tests run
// without downloading browser binaries. Override with PW_CHANNEL / PW_HEADLESS.
export default defineConfig({
	testDir: './tests/visual',
	timeout: 90_000,
	expect: { timeout: 15_000 },
	fullyParallel: false,
	workers: 1,
	reporter: [['list']],
	use: {
		baseURL: 'http://127.0.0.1:4173',
		channel: process.env.PW_CHANNEL ?? 'msedge',
		headless: process.env.PW_HEADLESS !== '0',
		viewport: { width: 1440, height: 1000 },
		launchOptions: {
			args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
		}
	},
	webServer: {
		command: 'bun run dev -- --host 127.0.0.1 --port 4173',
		url: 'http://127.0.0.1:4173',
		reuseExistingServer: true,
		timeout: 60_000,
		// These tests expect a provider that is not configured. Blank the key so a
		// local .env (used by the live run) does not turn the chat into a real call.
		env: { ...process.env, AI_API_KEY: '' }
	}
});
