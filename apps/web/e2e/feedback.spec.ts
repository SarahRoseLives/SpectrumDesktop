import { execFileSync } from 'node:child_process';
import type { Page } from '@playwright/test';
import { expect, test } from './test';
import { enterAsFree } from './free-account';

const container = process.env.FORGE_DB_CONTAINER ?? 'forge-postgres';

function sql(statement: string) {
	execFileSync(
		'docker',
		['exec', container, 'psql', '-U', 'forge', '-d', 'forge', '-c', statement],
		{ stdio: 'ignore' }
	);
}

async function login(page: Page, email: string) {
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill('forge-demo-password');
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
}

test('feedback reaches the admin inbox and returns a reply', async ({ page }) => {
	const email = await enterAsFree(page, 'Feedback Pilot');
	const title = `Waterfall freezes ${Date.now()}`;
	const details = 'The waterfall stops updating after about a minute on the RTL-SDR source.';

	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /feedback \/ report a bug/i }).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog).toBeVisible();
	await dialog.getByPlaceholder('what went wrong?').fill(title);
	await dialog.getByPlaceholder(/what did you do/i).fill(details);
	await dialog.getByRole('button', { name: '[ send feedback ]', exact: true }).click();
	await expect(dialog.getByText('feedback sent')).toBeVisible();
	await expect(dialog.locator('.report-card')).toContainText(title);
	await dialog.locator('.close-button').click();

	sql(`UPDATE users SET role = 'admin' WHERE lower(email) = lower('${email}')`);
	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /sign out/i }).click();
	await login(page, email);

	const bell = page.locator('button[title="Notifications"]');
	await expect(bell.locator('.notify-dot')).toBeVisible({ timeout: 10000 });
	await bell.click();
	await expect(page.getByText(/1 new feedback report/i)).toBeVisible();
	await page.getByRole('button', { name: /open feedback inbox/i }).click();

	const admin = page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: 'Admin' }) });
	await expect(admin).toBeVisible();
	await expect(admin.getByRole('button', { name: /^feedback/ })).toHaveClass(/active/);

	const row = admin.locator('.feedback-row').filter({ hasText: title });
	await expect(row).toContainText(details);
	await expect(row).toContainText(/webusb (yes|no)/i);
	await row.locator('select').first().selectOption('triaged');
	await row.locator('textarea').nth(1).fill('Thanks, this is reproducible.');
	await row.getByRole('button', { name: /save/i }).click();
	await expect(admin.getByText('feedback updated')).toBeVisible();
	await expect(row).toContainText('triaged');

	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /feedback \/ report a bug/i }).click();
	await dialog.getByRole('button', { name: /my reports/i }).click();
	await expect(dialog.locator('.report-card').filter({ hasText: title })).toContainText('triaged');
	await expect(dialog).toContainText('Thanks, this is reproducible.');
});
