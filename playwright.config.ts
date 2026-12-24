import { defineConfig, devices } from '@playwright/test';

// Visual and browser tests (TEST-001). Run with `bun run test:visual`.
// Golden tests use the pinned Chromium + SwiftShader setup in
// docs/development/environment.md.
export default defineConfig({
	testDir: './tests/visual',
	fullyParallel: false,
	forbidOnly: Boolean(process.env.CI),
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
	use: {
		baseURL: 'http://127.0.0.1:4173',
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure'
	},
	projects: [
		{
			name: 'chromium',
			use: {
				...devices['Desktop Chrome'],
				launchOptions: {
					args: [
						'--use-angle=swiftshader',
						'--enable-unsafe-swiftshader',
						'--disable-gpu-sandbox'
					]
				}
			}
		}
	],
	webServer: {
		command: 'bunx vite dev --host 127.0.0.1 --port 4173',
		url: 'http://127.0.0.1:4173',
		reuseExistingServer: !process.env.CI,
		timeout: 120_000
	}
});
