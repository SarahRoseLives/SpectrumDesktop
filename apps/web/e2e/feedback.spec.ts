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

test('feedback supports a threaded admin/reporter conversation until closed', async ({ page }) => {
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
	await page.getByRole('button', { name: /open feedback inbox/i }).click();

	const admin = page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: 'Admin' }) });
	await expect(admin).toBeVisible();
	await expect(admin.getByRole('button', { name: /^feedback/ })).toHaveClass(/active/);

	const row = admin.locator('.feedback-row').filter({ hasText: title });
	await expect(row).toContainText(details);
	await expect(row).toContainText(/webusb (yes|no)/i);
	await row.locator('.feedback-reply-form textarea').fill('Thanks, this is reproducible.');
	await row.getByRole('button', { name: /send reply/i }).click();
	await expect(admin.getByText('reply sent')).toBeVisible();
	await expect(row).toContainText('triaged');
	await expect(row).toContainText('Thanks, this is reproducible.');

	sql(`UPDATE users SET role = 'member' WHERE lower(email) = lower('${email}')`);
	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /sign out/i }).click();
	await login(page, email);
	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /feedback \/ report a bug/i }).click();
	await expect(dialog).toBeVisible();
	await dialog.getByRole('button', { name: /my reports/i }).click();
	const reporterCard = dialog.locator('.report-card').filter({ hasText: title });
	await expect(reporterCard).toContainText('Thanks, this is reproducible.');
	await reporterCard.locator('.reply-form textarea').fill('It still happens after a restart.');
	await reporterCard.getByRole('button', { name: /send reply/i }).click();
	await expect(dialog.getByText('reply sent')).toBeVisible();
	await expect(reporterCard).toContainText('It still happens after a restart.');
	await dialog.locator('.close-button').click();

	sql(`UPDATE users SET role = 'admin' WHERE lower(email) = lower('${email}')`);
	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /sign out/i }).click();
	await login(page, email);
	await expect(bell.locator('.notify-dot')).toBeVisible({ timeout: 10000 });
	await bell.click();
	await page.getByRole('button', { name: /open feedback inbox/i }).click();
	await expect(admin).toBeVisible();
	const nextRow = admin.locator('.feedback-row').filter({ hasText: title });
	await expect(nextRow).toContainText('It still happens after a restart.');
	await expect(nextRow).toContainText('needs reply');
	await nextRow.locator('.feedback-field select').first().selectOption('closed');
	await nextRow.getByRole('button', { name: /^\[ save \]$/ }).click();
	await expect(admin.getByText('feedback updated')).toBeVisible();
	await expect(nextRow).toContainText('closed');
	await expect(nextRow.locator('.feedback-closed-note')).toBeVisible();
});
