import { expect, test } from './test';
import { enterAsFree } from './free-account';

test('top bar clock switches between 12h and 24h and persists', async ({ page }) => {
	await enterAsFree(page);
	const clock = page.locator('.topbar .clock');
	const utc = page.locator('.topbar .clock-utc');
	await expect(utc).toHaveText(/^\d{2}:\d{2} UTC$/);
	await expect(clock).toContainText(/(AM|PM)/i);

	const settings = page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: 'Settings' }) });
	const twentyFour = settings.getByRole('button', { name: '24H', exact: true });
	await expect(twentyFour).toBeVisible();
	await twentyFour.click();
	await expect(clock).not.toContainText(/(AM|PM)/i);
	await expect(twentyFour).toBeEnabled();

	await page.reload();
	await expect(page.locator('.topbar')).toBeVisible();
	await expect(page.locator('.topbar .clock')).not.toContainText(/(AM|PM)/i);
	await expect(page.locator('.topbar .clock-utc')).toHaveText(/^\d{2}:\d{2} UTC$/);

	await page.locator('.topbar .clock').click();
	await expect(page.locator('.topbar .clock')).toContainText(/(AM|PM)/i);
	await expect(page.locator('.topbar .clock')).toBeEnabled();
	await page.reload();
	await expect(page.locator('.topbar .clock')).toContainText(/(AM|PM)/i);
});
