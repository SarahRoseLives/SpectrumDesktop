import { execFileSync } from 'node:child_process';
import type { Page } from '@playwright/test';
import { expect, test } from './test';
import { completeOnboarding } from './onboarding';

const container = process.env.FORGE_DB_CONTAINER ?? 'forge-postgres';

function sql(statement: string) {
	execFileSync(
		'docker',
		['exec', container, 'psql', '-U', 'forge', '-d', 'forge', '-c', statement],
		{ stdio: 'ignore' }
	);
}

async function signup(page: Page, email: string, password: string, name: string) {
	await page.goto('/?boot=skip');
	await page.getByRole('button', { name: /new here/i }).click();
	await page.locator('input[name="name"]').fill(name);
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill(password);
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
}

async function login(page: Page, email: string, password: string) {
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill(password);
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
}

test('admin can manage users and publish a release notice', async ({ page }) => {
	const email = `e2e-admin-${Date.now()}-${Math.random().toString(36).slice(2)}@forge.local`;
	const password = 'forge-demo-password';
	const version = `e2e-${Date.now()}`;
	const patreonEmail = `e2e-patreon-${Date.now()}@forge.local`;

	try {
		await signup(page, email, password, 'E2E Admin');
		await completeOnboarding(page);
		sql(`UPDATE users SET role = 'admin' WHERE lower(email) = lower('${email}')`);

		await page.locator('.user-button').click();
		await page.getByRole('button', { name: /sign out/i }).click();
		await expect(page.getByRole('heading', { name: /enter the spectrum/i })).toBeVisible();
		await login(page, email, password);

		const admin = page
			.locator('.window')
			.filter({ has: page.locator('.title', { hasText: 'Admin' }) });
		if (!(await admin.isVisible())) {
			await page.locator('.forge-button').click();
			await page
				.locator('.app-tile')
				.filter({ has: page.locator('.app-meta strong', { hasText: /^Admin$/ }) })
				.click();
		}
		await expect(admin).toBeVisible();
		await expect(admin.getByText('System control')).toBeVisible();

		await page.locator('.forge-button').click();
		const candidateNotes = page.locator('.app-tile', { hasText: 'Spectrum Notes' });
		await expect(candidateNotes.locator('.dev-badge')).toHaveText('dev');
		await page.keyboard.press('Escape');
		await expect(page.locator('.launcher-panel')).toHaveCount(0);

		await admin.getByRole('button', { name: /customers/i }).click();
		await expect(admin.locator('.admin-list').getByText(email, { exact: true })).toBeVisible();

		sql(
			`INSERT INTO users (email, name, password_hash, role, patreon_active) VALUES ('${patreonEmail}', 'Patreon Member', 'x', 'member', true)`
		);
		await admin.getByRole('button', { name: /refresh/i }).click();
		await admin.getByRole('button', { name: /customers/i }).click();
		const patreonRow = admin.locator('.customer-row').filter({ hasText: patreonEmail });
		await expect(patreonRow.locator('.plan-status')).toHaveText('premium · patreon');

		await admin.getByRole('button', { name: /operations/i }).click();
		await admin.locator('.release-panel input').fill(version);
		await admin.getByRole('button', { name: /publish update notice/i }).click();
		await expect(page.locator('.update-toast')).toContainText(version);

		await admin.locator('.release-panel input').fill('dev');
		await admin.getByRole('button', { name: /publish update notice/i }).click();
		await expect(page.locator('.update-toast')).toHaveCount(0);

		await admin.getByRole('button', { name: /apps/i }).click();
		await expect(admin.getByText('app catalog')).toBeVisible();
		await expect(admin.getByText('Spectrum Notes')).toBeVisible();
		const notesRow = admin.locator('.app-row').filter({ hasText: 'Spectrum Notes' });
		await expect(notesRow).toContainText('standard');
		await notesRow.locator('.category-control select').selectOption('control');
		await expect(admin.getByText(/moved to control/)).toBeVisible();
		await notesRow.locator('.category-control select').selectOption('utilities');
		await expect(admin.getByText(/moved to utilities/)).toBeVisible();
		await notesRow.getByRole('button', { name: /make premium/i }).click();
		await expect(notesRow).toContainText('premium');
		await notesRow.getByRole('button', { name: /make standard/i }).click();
		await expect(notesRow).toContainText('standard');
		await expect(notesRow).toContainText('CANDIDATE');
		await notesRow.getByRole('button', { name: /open candidate/i }).click();
		await expect(
			page.locator('.window').filter({ has: page.locator('.title', { hasText: 'Spectrum Notes' }) })
		).toBeVisible();
		await notesRow.getByRole('button', { name: /publish live/i }).click();
		await expect(admin.getByText(/is live for all users/)).toBeVisible();
		await expect(notesRow).toContainText('LIVE / 100%');

		await page.locator('.forge-button').click();
		const notesTile = page.locator('.app-tile', { hasText: 'Spectrum Notes' });
		await expect(notesTile).toBeVisible();
		await expect(notesTile.locator('.dev-badge')).toHaveCount(0);
		await notesTile.click();
		const notesWindow = page
			.locator('.window')
			.filter({ has: page.locator('.title', { hasText: 'Spectrum Notes' }) });
		await expect(notesWindow).toBeVisible();
		const notesFrame = page.frameLocator('.window iframe');
		await expect(notesFrame.getByRole('heading', { name: 'Spectrum Notes' })).toBeVisible();
		await expect(notesFrame.locator('#session')).toContainText('E2E Admin');
		await notesFrame.locator('#note').fill('catalog test note');
		await notesFrame.locator('#save').click();
		await expect(notesFrame.locator('#status')).toHaveText('saved locally');
	} finally {
		try {
			sql(`DELETE FROM users WHERE lower(email) = lower('${email}')`);
			sql(`DELETE FROM users WHERE lower(email) = lower('${patreonEmail}')`);
			sql(
				`UPDATE system_settings SET value = 'dev', updated_at = now() WHERE key = 'release_version'`
			);
			sql(
				`UPDATE app_releases SET visibility = 'admin', rollout_percent = 0 WHERE app_id = 'forge.notes'`
			);
			sql(`UPDATE apps SET premium = false WHERE id = 'forge.notes'`);
			sql(`UPDATE apps SET category = 'utilities' WHERE id = 'forge.notes'`);
		} catch {
			void 0;
		}
	}
});
