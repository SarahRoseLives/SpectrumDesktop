import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { expect, test } from './test';
import { enterAsFree } from './free-account';

const ISS_LINE1 = '1 25544U 98067A   26331.13747498  .00006288  00000+0  11956-3 0  9996';
const ISS_LINE2 = '2 25544  51.6313 213.6849 0007381  69.8495 290.3287 15.49629659597013';

interface Vec3 {
	x: number;
	y: number;
	z: number;
}

interface SatelliteLib {
	twoline2satrec(line1: string, line2: string): unknown;
	propagate(satrec: unknown, date: Date): { position: Vec3 | null };
	gstime(date: Date): number;
	eciToGeodetic(position: Vec3, gmst: number): { latitude: number; longitude: number };
	degreesLat(value: number): number;
	degreesLong(value: number): number;
}

function issSubpoint() {
	vm.runInThisContext(readFileSync('apps/predict-app/vendor/satellite.js', 'utf8'));
	const satellite = (globalThis as unknown as { satellite?: SatelliteLib }).satellite;
	if (!satellite) throw new Error('satellite.js did not load');
	const satrec = satellite.twoline2satrec(ISS_LINE1, ISS_LINE2);
	const now = new Date();
	const position = satellite.propagate(satrec, now).position;
	if (!position) throw new Error('ISS position unavailable');
	const geo = satellite.eciToGeodetic(position, satellite.gstime(now));
	return {
		lat: satellite.degreesLat(geo.latitude),
		lon: satellite.degreesLong(geo.longitude)
	};
}

const TLES = `ISS (ZARYA)
1 25544U 98067A   26331.13747498  .00006288  00000+0  11956-3 0  9996
2 25544  51.6313 213.6849 0007381  69.8495 290.3287 15.49629659597013
FUNCUBE-1 (AO-73)
1 39444U 13066AE  26330.88908376  .00004402  00000+0  26034-3 0  9990
2 39444  97.8483 306.1647 0035248  12.4582 347.7510 15.11495980704221
SAUDISAT 1C (SO-50)
1 27607U 02058C   26330.44842742  .00000528  00000+0  80158-4 0  9996
2 27607  64.5528 346.8404 0066987 232.4100 127.0913 14.83367165288523
`;

test('Predict loads TLEs and renders tracking data', async ({ page }) => {
	await page.route('**/api/v1/tle/amateur', (route) =>
		route.fulfill({ status: 200, contentType: 'text/plain', body: TLES })
	);
	await enterAsFree(page);
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill('predict');
	await page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^Predict$/ }) })
		.click();

	const window = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Predict' }) });
	await expect(window.locator('.title-mode')).toHaveText('TILE');
	const app = window.frameLocator('iframe');
	await expect(app.getByRole('heading', { name: 'Predict' })).toBeVisible({ timeout: 15000 });
	await expect(app.locator('#tle-status')).toContainText('2 tracked of 3', { timeout: 15000 });
	await expect(app.locator('.sat-row')).toHaveCount(2);
	await expect(app.locator('#details')).toContainText('ISS (ZARYA)');
	await expect(app.locator('#details')).toContainText('Azimuth');

	const subpoint = issSubpoint();
	// Wait for the late cloud-settings restore before overriding the observer.
	await page.waitForTimeout(800);
	await app.locator('#obs-lat').fill(subpoint.lat.toFixed(4));
	await app.locator('#obs-lon').fill(subpoint.lon.toFixed(4));
	await app.locator('#obs-lon').dispatchEvent('change');
	await app.locator('.sat-row', { hasText: 'ISS (ZARYA)' }).click();
	await expect(app.locator('#sky-dot')).toBeVisible();
	await expect(app.locator('#sky-below')).toBeHidden();

	await app.locator('.sat-row', { hasText: 'SAUDISAT 1C (SO-50)' }).click();
	await expect(app.locator('#details')).toContainText('SAUDISAT 1C (SO-50)');
	await expect(app.locator('#sky-name')).toContainText('SAUDISAT 1C (SO-50)');

	await app.locator('#obs-grid').fill('FN31');
	await app.locator('#grid-apply').click();
	await expect(app.locator('#obs-lat')).toHaveValue('41.5000');
	await expect(app.locator('#obs-lon')).toHaveValue('-73.0000');
	await expect(app.locator('#min-elevation')).toHaveValue('35');

	await app.locator('#min-elevation').fill('0');
	await app.locator('#min-elevation').dispatchEvent('change');
	await app.locator('#passes-tab').click();
	await expect(app.locator('.pass-table thead')).toContainText('AOS');
	await expect(app.locator('.pass-table tbody tr').first()).toBeVisible({ timeout: 15000 });
	await expect(app.locator('.pass-note')).toContainText('max elevation ≥ 0°');
	await app.locator('#tracking-tab').click();
	await expect(app.locator('#details')).toContainText('Next AOS / LOS');

	await app.locator('.sat-config summary').click();
	await app.locator('.available-row', { hasText: 'FUNCUBE-1 (AO-73)' }).click();
	await expect(app.locator('.sat-row')).toHaveCount(3);
	await app.locator('.sat-row', { hasText: 'FUNCUBE-1 (AO-73)' }).click();
	await expect(app.locator('#details')).toContainText('FUNCUBE-1 (AO-73)');

	await window.locator('.window-action.close').click();
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill('predict');
	await page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^Predict$/ }) })
		.click();
	const reopened = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Predict' }) })
		.frameLocator('iframe');
	await expect(reopened.locator('#obs-grid')).toHaveValue(/^FN31/);
	await expect(reopened.locator('#min-elevation')).toHaveValue('0');
	await expect(reopened.locator('.sat-row')).toHaveCount(3);
});
