import { expect, test } from './test';
import { enterAsFree } from './free-account';

test('application catalog groups by category, searches, and filters hardware', async ({ page }) => {
	await enterAsFree(page);
	await page.locator('.forge-button').click();

	const panel = page.locator('.launcher-panel');
	await expect(panel).toBeVisible();
	const search = panel.getByRole('searchbox', { name: 'Search application catalog' });
	await expect(search).toBeFocused();

	const bounds = await panel.boundingBox();
	expect(bounds?.height ?? 0).toBeLessThanOrEqual(570);
	const overflow = await panel
		.locator('.catalog-scroll')
		.evaluate((element) => getComputedStyle(element).overflowY);
	expect(overflow).toBe('auto');

	await expect(panel.locator('.app-section-head', { hasText: 'receive' })).toBeVisible();
	await expect(panel.locator('.app-section-head', { hasText: 'decode' })).toBeVisible();
	await expect(panel.locator('.app-section-head', { hasText: 'utilities' })).toBeVisible();
	await expect(panel.locator('.app-section-head', { hasText: 'diagnostics' })).toBeVisible();
	await expect(panel.locator('.app-section-head', { hasText: 'control' })).toBeVisible();

	const kiss = panel.locator('.app-tile').filter({ hasText: 'KissConsole' });
	await expect(kiss).toBeVisible();
	await expect(kiss.locator('.hardware-badge')).toHaveText(['SERIAL', 'BLE']);

	const sdr = panel.locator('.app-tile').filter({ hasText: 'Spectrum SDR' });
	await expect(sdr).toBeVisible();
	await expect(sdr.locator('.hardware-badge')).toHaveText([
		'RTL',
		'HACKRF',
		'AIRSPY',
		'PLUTO',
		'IQ BUS'
	]);

	const pocsag = panel.locator('.app-tile').filter({ hasText: 'POCSAG' });
	await expect(pocsag).toBeVisible();
	await expect(pocsag.locator('.hardware-badge')).toHaveText(['IQ BUS']);

	const meshcore = panel
		.locator('.app-tile')
		.filter({ hasText: 'MeshCore' })
		.filter({ hasNotText: 'TRX' });
	await expect(meshcore).toBeVisible();
	await expect(meshcore.locator('.hardware-badge')).toHaveText(['RTL', 'AIRSPY']);

	await panel.getByRole('button', { name: 'HackRF', exact: true }).click();
	await expect(panel.locator('.app-tile', { hasText: 'DECT' })).toBeVisible();
	await expect(panel.locator('.app-tile', { hasText: 'Spectrum SDR' })).toBeVisible();
	await expect(meshcore).toHaveCount(0);
	await expect(panel.locator('.app-tile', { hasText: 'SpectrumITC' })).toHaveCount(0);

	await panel.locator('.filter-chip', { hasText: 'RTL-SDR' }).click();
	await expect(panel.locator('.app-tile', { hasText: 'Spectrum SDR' })).toBeVisible();
	await expect(panel.locator('.app-tile', { hasText: 'SpectrumITC' })).toBeVisible();
	await expect(meshcore).toBeVisible();
	await expect(panel.locator('.app-tile', { hasText: 'DECT' })).toHaveCount(0);

	await panel.locator('.filter-chip', { hasText: 'no radio' }).click();
	await expect(
		panel
			.locator('.app-tile')
			.filter({ has: page.locator('.app-meta strong', { hasText: /^Settings$/ }) })
	).toBeVisible();
	await expect(
		panel
			.locator('.app-tile')
			.filter({ has: page.locator('.app-meta strong', { hasText: /^Signal Library$/ }) })
	).toBeVisible();
	await expect(panel.locator('.app-tile', { hasText: 'Spectrum SDR' })).toHaveCount(0);

	await panel.locator('.filter-chip', { hasText: 'Airspy' }).click();
	await expect(panel.locator('.app-tile', { hasText: 'Spectrum SDR' })).toBeVisible();
	await expect(panel.locator('.app-tile', { hasText: 'DECT' })).toHaveCount(0);

	await panel.locator('.filter-chip', { hasText: 'IQ Bus' }).click();
	await expect(panel.locator('.app-tile', { hasText: 'Spectrum SDR' })).toBeVisible();
	await expect(pocsag).toBeVisible();
	await expect(panel.locator('.app-tile', { hasText: 'DECT' })).toHaveCount(0);

	await panel.getByRole('button', { name: 'PlutoSDR', exact: true }).click();
	await expect(panel.locator('.app-tile', { hasText: 'Spectrum SDR' })).toBeVisible();
	await expect(panel.locator('.app-tile', { hasText: 'DECT' })).toHaveCount(0);

	await panel.locator('.filter-chip', { hasText: 'all' }).click();
	await search.fill('spectrumitc');
	await expect(panel.locator('.app-tile')).toHaveCount(1);
	await expect(panel.locator('.app-tile', { hasText: 'SpectrumITC' })).toBeVisible();
	await expect(panel.locator('.app-section-head', { hasText: 'decode' })).toBeVisible();

	await search.press('Escape');
	await expect(search).toHaveValue('');
	await expect(panel).toBeVisible();
	await search.press('Escape');
	await expect(panel).toHaveCount(0);

	while ((await page.locator('.window:visible .window-action.close').count()) > 0) {
		await page.locator('.window:visible .window-action.close').first().click();
	}
	await expect(page.locator('.empty-workspace')).toBeVisible();
	await expect(page.locator('.empty-grid .empty-app').first()).toBeVisible();
});

test('enter launches the top catalog search result', async ({ page }) => {
	await enterAsFree(page);
	await page.locator('.forge-button').click();

	const panel = page.locator('.launcher-panel');
	const search = panel.getByRole('searchbox', { name: 'Search application catalog' });
	await search.fill('spectrum');
	await expect(panel.locator('.app-tile').first()).toContainText('Spectrum SDR');

	await search.press('Enter');
	await expect(panel).toHaveCount(0);
	await expect(
		page
			.locator('.window:visible')
			.filter({ has: page.locator('.title', { hasText: 'Spectrum SDR' }) })
	).toBeVisible();
});
