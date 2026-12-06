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

async function signup(page: Page, email: string) {
	await page.goto('/?boot=skip');
	await page.getByRole('button', { name: /new here/i }).click();
	await page.locator('input[name="name"]').fill('Trial Pilot');
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill('forge-demo-password');
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
}

type TrialSession = {
	premium: boolean;
	premiumTrialEndsAt?: string;
	premiumTrialNoticeSeen: boolean;
};

test('free accounts get a 7-day premium trial popup and can open customization', async ({
	page
}) => {
	const email = `trial-flow-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
	sql(`UPDATE apps SET premium = true WHERE id IN ('dedective', 'openitc')`);
	try {
		await signup(page, email);
		const session = await page.evaluate(async (): Promise<TrialSession> => {
			const response = await fetch('/api/v1/session', { credentials: 'include' });
			return (await response.json()) as TrialSession;
		});
		test.skip(!session.premiumTrialEndsAt, 'premium trial flag is not enabled');
		expect(session.premium).toBe(true);
		expect(session.premiumTrialNoticeSeen).toBe(false);
		await completeOnboarding(page);

		const trial = page.locator('.trial-window');
		await expect(trial).toBeVisible({ timeout: 10000 });
		await expect(trial).toContainText(/7-day trial active/i);
		await expect(trial).toContainText(/Custom desktop background/i);
		await expect(trial).toContainText(/Window transparency controls/i);
		await trial.getByRole('button', { name: /Amber Bench/i }).click();
		await expect
			.poll(() =>
				page.evaluate(() =>
					document.documentElement.style.getPropertyValue('--forge-theme-wallpaper')
				)
			)
			.toContain('rgba(251, 191, 36, 0.12)');
		await trial.getByRole('button', { name: /customize my desktop/i }).click();

		const settings = page
			.locator('.window:visible')
			.filter({ has: page.locator('.title', { hasText: 'Settings' }) });
		await expect(settings).toBeVisible();
		await expect(settings.locator('.nav-item', { hasText: 'customize' })).toHaveClass(/active/);
		await expect(settings.locator('.theme-card.selected')).toContainText('Amber Bench');
		await expect(page.locator('.trial-window')).toHaveCount(0);

		await settings.locator('.nav-item', { hasText: 'plan' }).click();
		await expect(settings).toContainText('Premium trial');
		await expect(settings).toContainText('keep premium');

		await page.reload();
		await expect(page.locator('.topbar')).toBeVisible();
		await expect(page.locator('.trial-window')).toHaveCount(0);
		await page.locator('.user-button').click();
		await expect(page.getByRole('button', { name: /verify email/i })).toBeVisible();
		await page.locator('.menu-backdrop').click();
		await page.locator('.forge-button').click();
		await page.getByRole('button', { name: 'premium', exact: true }).click();
		await expect(page.locator('.app-tile', { hasText: 'DECT' })).toBeVisible();
		await expect(page.locator('.app-tile', { hasText: 'SpectrumITC' })).toBeVisible();
	} finally {
		sql(`DELETE FROM users WHERE email = '${email}'`);
		sql(`UPDATE apps SET premium = false WHERE id IN ('dedective', 'openitc')`);
	}
});
