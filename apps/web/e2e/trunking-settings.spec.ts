import { expect, test } from './test';
import { enterAsFree } from './free-account';

async function openTrunking(page: import('@playwright/test').Page) {
	await page.locator('.forge-button').click();
	const tile = page.locator('.app-tile', { hasText: 'Spectrum Trunking' });
	await expect(tile).toBeVisible({ timeout: 15000 });
	await tile.click();
	const app = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Spectrum Trunking' }) });
	const frame = app.frameLocator('iframe');
	await expect(frame.getByRole('heading', { name: 'Spectrum Trunking' })).toBeVisible({
		timeout: 15000
	});
	await expect(frame.locator('#start')).toBeEnabled({ timeout: 15000 });
	return { app, frame };
}

test('Spectrum Trunking persists scanner settings per account', async ({ page }) => {
	await enterAsFree(page);
	const first = await openTrunking(page);
	await first.frame.locator('#control').fill('772.5');
	await first.frame.locator('#gain').fill('38.4');
	await first.frame.locator('#ppm').fill('3');
	await first.frame.locator('#nac-filter').fill('0x348');
	await first.frame.locator('#filter-mode').selectOption('allow');
	await first.frame.locator('#audio').uncheck();
	await page.waitForTimeout(400);
	await first.app.locator('.window-action.close').click();

	await page.reload();
	await expect(page.locator('.topbar')).toBeVisible();
	const second = await openTrunking(page);
	await expect(second.frame.locator('#control')).toHaveValue('772.5');
	await expect(second.frame.locator('#gain')).toHaveValue('38.4');
	await expect(second.frame.locator('#ppm')).toHaveValue('3');
	await expect(second.frame.locator('#nac-filter')).toHaveValue('0x348');
	await expect(second.frame.locator('#filter-mode')).toHaveValue('allow');
	await expect(second.frame.locator('#audio')).not.toBeChecked();
});
