import { expect, test } from './test';
import { enterAsFree } from './free-account';

test('SpectrumITC loads the decoder and asks for RTL permission', async ({ page }) => {
	await enterAsFree(page);
	await page.locator('.forge-button').click();
	const tile = page.locator('.app-tile', { hasText: 'SpectrumITC' });
	await expect(tile).toBeVisible({ timeout: 15000 });
	await tile.click();

	const openitc = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'SpectrumITC' }) });
	const frame = openitc.frameLocator('iframe');
	await expect(frame.getByRole('heading', { name: 'SpectrumITC' })).toBeVisible({ timeout: 15000 });
	await expect(frame.locator('#start')).toBeEnabled({ timeout: 15000 });
	await expect(frame.locator('#status-line')).not.toContainText(/loading decoder/i);
	await expect(frame.locator('#bias')).not.toBeChecked();
	await frame.locator('#start').click();
	await expect(page.locator('.device-prompt')).toBeVisible();
	await page.locator('.device-prompt button', { hasText: /cancel/i }).click();
	await expect(frame.locator('#error')).toContainText(/cancelled/i);
});
