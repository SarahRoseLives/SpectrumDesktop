import { expect, test } from '@playwright/test';

test('capability probe reports the core APIs', async ({ page }) => {
	await page.goto('/capabilities');
	await expect(page.getByRole('heading', { name: /system capability probe/i })).toBeVisible();
	await expect(page.locator('[data-testid="capability-secure-context"]')).toBeVisible();
	await expect(page.locator('[data-testid="capability-webusb"]')).toBeVisible();
	await expect(page.locator('[data-testid="capability-webserial"]')).toBeVisible();
	await expect(page.locator('[data-testid="capability-webgpu"]')).toBeVisible();
	await expect(page.locator('[data-testid="capability-shared-array-buffer"]')).toBeVisible();
	await expect(page.locator('[data-testid="capability-shared-array-buffer"]')).toHaveAttribute(
		'data-status',
		'supported'
	);
	await expect(page.locator('[data-testid="capability-cross-origin-isolation"]')).toHaveAttribute(
		'data-status',
		'supported'
	);
	await expect(page.locator('[data-testid="capability-opfs"]')).toBeVisible();
	await expect(page.locator('[data-testid="capability-webgpu"]')).not.toHaveAttribute(
		'data-status',
		'checking',
		{ timeout: 10_000 }
	);
});
