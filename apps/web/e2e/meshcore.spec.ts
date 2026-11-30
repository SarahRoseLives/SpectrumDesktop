import { expect, test } from './test';
import { enterAsFree } from './free-account';

test('MeshCore loads the decoder and requests RTL permission', async ({ page }) => {
	await enterAsFree(page);
	await page.locator('.forge-button').click();

	const tile = page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^MeshCore$/ }) });
	await expect(tile).toBeVisible({ timeout: 15000 });
	await expect(tile.locator('.hardware-badge')).toHaveText(['RTL', 'AIRSPY']);
	await tile.click();

	const app = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: /^MeshCore$/ }) });
	const frame = app.frameLocator('iframe');
	await expect(frame.getByRole('heading', { name: 'MeshCore', exact: true })).toBeVisible({
		timeout: 15000
	});
	await frame.locator('#key-label').fill('Test');
	await frame.locator('#key-value').fill('000102030405060708090a0b0c0d0e0f');
	await frame.locator('#key-add').click();
	await expect(frame.locator('#key-list .key-row', { hasText: 'Test' })).toBeVisible();
	await expect(
		frame.locator('#key-list .key-row', { hasText: 'Test' }).locator('.hash')
	).not.toHaveText('...');
	await frame.locator('#tab-map').click();
	await expect(frame.locator('#map.leaflet-container')).toBeVisible();
	await frame.locator('#tab-chat').click();

	await expect(frame.locator('#start')).toBeEnabled({ timeout: 20000 });
	await frame.locator('#start').click();
	await expect(page.locator('.device-prompt')).toBeVisible();
	await page.locator('.device-prompt button', { hasText: /cancel/i }).click();
	await expect(frame.locator('#error')).toContainText(/cancelled/i);
});
