import { expect, test } from './test';
import { enterAsFree } from './free-account';

async function openCatalogApp(page: Parameters<typeof enterAsFree>[0], name: string) {
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill(name);
	const tile = page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: new RegExp(`^${name}$`) }) });
	await expect(tile).toBeVisible({ timeout: 15000 });
	await tile.click();
	return page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: name }) })
		.frameLocator('iframe');
}

test('Signal Library saves, searches, edits, and deletes a discovery', async ({ page }) => {
	await enterAsFree(page, 'Library Pilot');
	const sdr = await openCatalogApp(page, 'Spectrum SDR');
	const sourceDrawer = sdr.locator('details.drawer', { hasText: 'Source' });
	const radioDrawer = sdr.locator('details.drawer', { hasText: 'Radio' });
	await expect(radioDrawer.locator('#record')).toBeVisible({ timeout: 15000 });
	await expect(radioDrawer.locator('#library-save')).toBeVisible({ timeout: 15000 });
	await expect(sourceDrawer.locator('#record')).toHaveCount(0);
	await expect(sourceDrawer.locator('#library-save')).toHaveCount(0);
	await sdr.locator('#frequency').fill('131.550000');
	await sdr.locator('#frequency').dispatchEvent('change');
	await sdr.locator('#library-save').click();
	await expect(page.locator('.library-prompt')).toBeVisible();
	await page.locator('#library-title').fill('ACARS 131.550');
	await page.locator('#library-tags').fill('airband, acars');
	await page.locator('.library-prompt button', { hasText: /^\[ save \]$/ }).click();
	await expect(sdr.locator('#library-state')).toContainText('saved', { timeout: 15000 });

	const library = await openCatalogApp(page, 'Signal Library');
	await expect(library.locator('#library-status')).toContainText('ready', { timeout: 15000 });
	await expect(library.locator('.record').first()).toContainText('ACARS 131.550');

	await library.locator('#search-text').fill('ACARS');
	await library.locator('#search-form').press('Enter');
	await expect(library.locator('.record')).toHaveCount(1);
	await library.locator('.record').first().click();
	await expect(library.locator('#detail-panel')).toContainText('ACARS 131.550');
	await expect(library.locator('#detail-panel')).toContainText('airband');

	await library.locator('#detail-panel button', { hasText: 'open app' }).click();
	await expect(sdr.locator('#frequency')).toHaveValue('131.550000', { timeout: 15000 });

	await library.locator('#detail-panel input').first().fill('Updated ACARS');
	await library.locator('#detail-panel button', { hasText: 'save changes' }).click();
	await expect(library.locator('.record').first()).toContainText('Updated ACARS');

	await library.locator('#detail-panel button', { hasText: 'delete' }).click();
	await expect(library.locator('.record')).toHaveCount(0);
	await expect(library.locator('#library-list')).toContainText('no saved discoveries');
});
