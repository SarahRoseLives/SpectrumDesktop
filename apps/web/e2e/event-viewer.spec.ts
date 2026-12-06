import { execFileSync } from 'node:child_process';
import { expect, test } from './test';
import { enterAsFree } from './free-account';

const container = process.env.FORGE_DB_CONTAINER ?? 'forge-postgres';

function sql(statement: string) {
	execFileSync(
		'docker',
		['exec', container, 'psql', '-U', 'forge', '-d', 'forge', '-c', statement],
		{
			stdio: 'ignore'
		}
	);
}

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

test('Event Viewer records, filters, inspects, and clears decoder events', async ({ page }) => {
	await enterAsFree(page, 'Event Viewer Pilot');

	const source = await openCatalogApp(page, 'Event Test Source');
	await source.locator('#emit').click();
	await expect(source.locator('#state')).toHaveText('accepted', { timeout: 15000 });

	const sourceWindow = page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: 'Event Test Source' }) });
	await sourceWindow.locator('.window-action.history').click();
	const viewer = page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: 'Event Viewer' }) })
		.frameLocator('iframe');
	await expect(viewer.locator('#viewer-status')).toContainText('ready', { timeout: 15000 });
	await expect(viewer.locator('#event-list tr')).toHaveCount(1);
	await expect(viewer.locator('#event-list')).toContainText('Fixture event alpha');
	await expect(viewer.locator('#retention')).toContainText('30-day history');
	await expect(viewer.locator('#retention-upgrade')).toBeVisible();
	await expect(viewer.locator('#retention-upgrade')).toContainText('90 days');
	await expect(viewer.locator('#source-list')).toContainText('Event Test Source');

	await viewer.locator('#filter-text').fill('alpha');
	await viewer.locator('#filter-form button[type="submit"]').click();
	await expect(viewer.locator('#event-list tr')).toHaveCount(1);
	await viewer.locator('#event-list tr').click();
	await expect(viewer.locator('#detail-panel')).toContainText('Fixture event alpha');
	await expect(viewer.locator('#detail-panel')).toContainText('fixture raw');
	await expect(viewer.locator('#detail-panel')).toContainText('145.5000 MHz');

	await viewer.locator('#quick-save-event').click();
	await expect(viewer.locator('#viewer-message')).toContainText('Quick-saved to Signal Library.');

	const library = await openCatalogApp(page, 'Signal Library');
	await expect(library.locator('#library-status')).toContainText('ready', { timeout: 15000 });
	await expect(library.locator('.record').first()).toContainText('Fixture event alpha');

	await viewer.locator('#clear-log').click();
	await expect(viewer.locator('#clear-log')).toHaveText('[ confirm clear ]');
	await viewer.locator('#clear-log').click();
	await expect(viewer.locator('#event-list tr')).toHaveCount(0, { timeout: 15000 });

	await viewer.locator('#retention-upgrade').click();
	await expect(
		page.locator('.window').filter({ has: page.locator('.title', { hasText: 'Spectrum Premium' }) })
	).toBeVisible();
});

test('Premium Event Viewer reports 90-day retention', async ({ page }) => {
	const email = await enterAsFree(page, 'Event Premium Pilot');
	sql(`UPDATE users SET subscription_status = 'active' WHERE lower(email) = lower('${email}')`);
	await page.reload();
	await expect(page.locator('.topbar')).toBeVisible();

	const viewer = await openCatalogApp(page, 'Event Viewer');
	await expect(viewer.locator('#viewer-status')).toContainText('ready', { timeout: 15000 });
	await expect(viewer.locator('#retention')).toContainText('90-day history');
	await expect(viewer.locator('#retention-upgrade')).toBeHidden();
});
