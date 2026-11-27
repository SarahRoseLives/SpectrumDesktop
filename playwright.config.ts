import { defineConfig, devices } from '@playwright/test';

const chromiumExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium';

export default defineConfig({
	testDir: './apps/web/e2e',
	globalSetup: './apps/web/e2e/global-setup.ts',
	globalTeardown: './apps/web/e2e/global-teardown.ts',
	fullyParallel: false,
	workers: 1,
	timeout: 30_000,
	expect: {
		timeout: 8_000
	},
	reporter: [['list']],
	use: {
		baseURL: 'http://127.0.0.1:5173',
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
		video: 'off'
	},
	projects: [
		{
			name: 'chromium',
			use: {
				...devices['Desktop Chrome'],
				viewport: { width: 1440, height: 900 },
				launchOptions: {
					executablePath: chromiumExecutable,
					args: ['--no-sandbox', '--disable-dev-shm-usage']
				}
			}
		}
	],
	webServer: [
		{
			command: 'pnpm dev',
			url: 'http://127.0.0.1:5173',
			reuseExistingServer: true,
			timeout: 120_000
		},
		{
			command: 'go run ./services/api',
			url: 'http://127.0.0.1:8080/api/v1/health',
			reuseExistingServer: true,
			timeout: 120_000,
			env: {
				...process.env,
				FORGE_ALLOW_FREE_SIGNUP: '1',
				FORGE_GUEST_DAILY_BYPASS: '1'
			}
		}
	]
});
