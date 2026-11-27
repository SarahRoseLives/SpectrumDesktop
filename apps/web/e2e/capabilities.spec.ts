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

test('PWA manifest, icons, and service worker are served', async ({ request }) => {
	const manifest = await request.get('/manifest.webmanifest');
	expect(manifest.ok()).toBe(true);
	const body = (await manifest.json()) as {
		name: string;
		display: string;
		icons: Array<{ src: string; sizes: string }>;
	};
	expect(body.name).toBe('SpectrumDesktop');
	expect(body.display).toBe('standalone');
	expect(body.icons).toEqual(
		expect.arrayContaining([
			expect.objectContaining({ src: '/icon-192.png', sizes: '192x192' }),
			expect.objectContaining({ src: '/icon-512.png', sizes: '512x512' })
		])
	);
	for (const icon of body.icons) {
		expect((await request.get(icon.src)).ok()).toBe(true);
	}
	expect((await request.get('/sw.js')).ok()).toBe(true);
});
