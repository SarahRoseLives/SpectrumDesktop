import { expect, test } from './test';
import { enterAsFree } from './free-account';

async function openTaskManager(page: import('@playwright/test').Page) {
	await page.locator('.forge-button').click();
	await page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^Task Manager$/ }) })
		.click();
	return page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: 'Task Manager' }) });
}

test('Task Manager shows the current session and open apps', async ({ page }) => {
	await enterAsFree(page, 'Activity Pilot');
	const taskManager = await openTaskManager(page);
	await expect(taskManager.locator('h1')).toHaveText('Task Manager');
	await expect(taskManager.locator('.tabs')).toContainText('this session');
	await expect(taskManager.locator('.stats')).toContainText('open apps');
	await expect(taskManager.locator('.app-list .app-row')).toHaveCount(3);
	await expect(taskManager.locator('.app-list')).toContainText('Task Manager');
	await expect(taskManager.locator('.privacy')).toContainText('Window titles, files, frequencies');
});

async function promote(email: string) {
	const { execFileSync } = await import('node:child_process');
	execFileSync('docker', [
		'exec',
		process.env.FORGE_DB_CONTAINER ?? 'forge-postgres',
		'psql',
		'-U',
		'forge',
		'-d',
		'forge',
		'-c',
		`UPDATE users SET role = 'admin' WHERE lower(email) = lower('${email}')`
	]);
}

async function relogin(page: import('@playwright/test').Page, email: string) {
	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /sign out/i }).click();
	await expect(page.getByRole('heading', { name: /enter the spectrum/i })).toBeVisible();
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill('forge-demo-password');
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
}

test('admin Fleet exposes analytics over activity history', async ({ page }) => {
	const email = await enterAsFree(page, 'Fleet Analyst');
	await promote(email);
	await relogin(page, email);
	const taskManager = await openTaskManager(page);
	await expect(taskManager.locator('.tabs')).toContainText('fleet');
	await taskManager.locator('.tabs button', { hasText: 'fleet' }).click();
	await expect(taskManager.locator('.stats')).toContainText('online now');
	await expect(taskManager.locator('.user-row').first()).toBeVisible();
	await taskManager.locator('.tabs button', { hasText: 'analytics' }).click();
	await expect(taskManager.locator('.insights-panel')).toBeVisible();
	await expect(taskManager.locator('.insights .insight').first()).toBeVisible();
	await expect(taskManager.locator('.panel-head', { hasText: 'app adoption' })).toBeVisible();
	await expect(taskManager.locator('.table-row').first()).toBeVisible();
	await expect(taskManager.locator('.panel-head', { hasText: 'device cohorts' })).toBeVisible();
	await expect(taskManager.locator('.panel-head', { hasText: 'premium vs free' })).toBeVisible();
});
