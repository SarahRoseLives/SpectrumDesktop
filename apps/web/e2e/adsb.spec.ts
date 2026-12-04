import { expect, test } from './test';
import { enterAsFree } from './free-account';

test('Spectrum ADSB exposes the 1090 MHz receiver controls', async ({ page }) => {
	await enterAsFree(page, 'ADSB Pilot');
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill('Spectrum ADSB');
	const tile = page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^Spectrum ADSB$/ }) });
	await expect(tile).toBeVisible({ timeout: 15000 });
	await tile.click();
	const app = page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum ADSB' }) })
		.frameLocator('iframe');
	await expect(app.locator('#start')).toBeVisible({ timeout: 15000 });
	await expect(app.locator('#source')).toHaveValue('rtl');
	await expect(app.locator('#stat-messages')).toHaveText('0');
	await expect(app.locator('#empty')).toContainText('no aircraft yet');
	await app.locator('#source').selectOption('airspy');
	await expect(app.locator('#source')).toHaveValue('airspy');
});
