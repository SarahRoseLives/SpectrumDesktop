import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';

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

async function enterAdmin(page: Page) {
	const email = `e2e-dect-${Date.now()}-${Math.random().toString(36).slice(2)}@forge.local`;
	const password = 'forge-demo-password';
	await page.goto('/?boot=skip');
	await page.getByRole('button', { name: /new here/i }).click();
	await page.locator('input[name="name"]').fill('DECT Admin');
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill(password);
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
	sql(`UPDATE users SET role = 'admin' WHERE lower(email) = lower('${email}')`);
	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /sign out/i }).click();
	await expect(page.getByRole('heading', { name: /enter the forge/i })).toBeVisible();
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill(password);
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
	return email;
}

test('DeDECTive decodes packets from a live HackRF channel', async ({ page, context }) => {
	test.skip(process.env.FORGE_DECT_HW !== '1', 'set FORGE_DECT_HW=1 with a HackRF and DECT signal');
	const email = await enterAdmin(page);
	try {
		await page.locator('.forge-button').click();
		await page.locator('.app-tile', { hasText: 'DeDECTive' }).click();
		const app = page.locator('.dect-test');
		await expect(app).toBeVisible();

		const cdp = await context.newCDPSession(page);
		await cdp.send('DeviceAccess.enable');
		cdp.on('DeviceAccess.deviceRequestPrompted', (event) => {
			const device = event.devices.find((item) => /hackrf/i.test(item.name)) ?? event.devices[0];
			if (device) void cdp.send('DeviceAccess.selectPrompt', { id: event.id, deviceId: device.id });
		});

		await app.getByRole('button', { name: /select hackrf/i }).click();
		await expect(app.locator('.device')).toBeVisible({ timeout: 15000 });
		const autoScan = app.locator('input[type="checkbox"]').first();
		if (await autoScan.isChecked()) await autoScan.uncheck();
		await app.getByRole('button', { name: /start capture/i }).click();
		await expect(app.locator('[data-metric="packets"]')).not.toHaveText('0', { timeout: 30000 });
		await expect(app.locator('[data-metric="active"]')).not.toHaveText('0');
		await app.getByRole('button', { name: /stop/i }).click();
	} finally {
		try {
			sql(`DELETE FROM users WHERE lower(email) = lower('${email}')`);
		} catch {
			void 0;
		}
	}
});
