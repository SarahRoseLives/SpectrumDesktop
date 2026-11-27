import { expect, type Page } from '@playwright/test';
import { completeOnboarding } from './onboarding';

export async function enterAsFree(page: Page, name = 'Free Pilot'): Promise<string> {
	const email = `playwright-free-${Date.now()}-${Math.random().toString(36).slice(2)}@forge.local`;
	await page.goto('/?boot=skip');
	await page.getByRole('button', { name: /new here/i }).click();
	await page.locator('input[name="name"]').fill(name);
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill('forge-demo-password');
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
	await expect(page.locator('.window:visible')).toHaveCount(2);
	await completeOnboarding(page);
	await expect(page.locator('.desktop')).toHaveAttribute('data-layout-status', 'saved', {
		timeout: 10000
	});
	return email;
}
