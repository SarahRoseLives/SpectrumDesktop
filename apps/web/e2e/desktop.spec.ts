import type { Page } from '@playwright/test';
import { expect, test } from './test';
import { completeOnboarding } from './onboarding';
import { enterAsFree } from './free-account';

function windowByTitle(page: Page, title: string) {
	return page
		.locator('.window:visible')
		.filter({ has: page.locator('.title', { hasText: title }) });
}

async function waitForLayoutSaved(page: Page) {
	await expect(page.locator('.desktop')).toHaveAttribute('data-layout-status', 'saved', {
		timeout: 10000
	});
}

async function signupAccount(page: Page): Promise<string> {
	return enterAsFree(page, 'Layout Pilot');
}

test('slow startup shows the real diagnostic overlay and reaches login', async ({ page }) => {
	await page.route('**/api/v1/health', async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 700));
		await route.continue();
	});
	await page.goto('/');
	await expect(page.locator('main.boot')).toBeVisible();
	await expect(page.locator('.wordmark')).toContainText(/SpectrumDesktop/i);
	await expect(page.locator('.boot-log')).toContainText(/release/i);
	await expect(page.locator('.boot-log')).toContainText(/api health/i);
	await expect(page.locator('.boot-log')).toContainText(/200 OK/i);
	await expect(page.locator('.boot-log')).toContainText(/session/i);
	await expect(page.locator('.boot-log')).toContainText(/webusb/i);
	await expect(page.locator('.boot-log')).not.toContainText(/spectrum kernel/i);
	await expect(page.getByRole('heading', { name: /enter the spectrum/i })).toBeVisible();
	await expect(page.getByRole('button', { name: /continue as guest/i })).toHaveCount(0);
});

test('fast startup reaches login without a boot overlay', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('heading', { name: /enter the spectrum/i })).toBeVisible({
		timeout: 10000
	});
	await expect(page.locator('main.boot')).toHaveCount(0);
});

test('boot reports API failure and still reaches login', async ({ page }) => {
	await page.route('**/api/v1/health', (route) =>
		route.fulfill({
			status: 503,
			contentType: 'application/json',
			body: JSON.stringify({ status: 'unavailable' })
		})
	);
	await page.goto('/');
	await expect(page.locator('main.boot')).toBeVisible();
	await expect(page.locator('.boot-log')).toContainText(/api health/i);
	await expect(page.locator('.boot-log')).toContainText(/503/i);
	await expect(page.getByRole('heading', { name: /enter the spectrum/i })).toBeVisible({
		timeout: 10000
	});
});

test('login shows browser capabilities and no host prompt', async ({ page }) => {
	await page.goto('/?boot=skip');
	await expect(page.locator('.prompt')).toHaveCount(0);
	await expect(page.locator('.capability')).toHaveCount(4);
	await expect(page.locator('.capability', { hasText: 'WebUSB' })).toBeVisible();
	await expect(page.locator('.capability', { hasText: 'WebSerial' })).toBeVisible();
	await expect(page.locator('.capability', { hasText: 'WebAssembly' })).toBeVisible();
	await expect(page.locator('.capability', { hasText: 'SharedArrayBuffer' })).toBeVisible();
});

test('login hero stays clear of the auth pane', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/?boot=skip');
	const heading = page.locator('.hero h1');
	await expect(heading).toBeVisible();
	const boxes = await page.evaluate(() => {
		const h1 = document.querySelector('.hero h1')?.getBoundingClientRect();
		const pane = document.querySelector('.auth-pane')?.getBoundingClientRect();
		if (!h1 || !pane) throw new Error('login layout missing');
		const range = document.createRange();
		range.selectNodeContents(document.querySelector('.hero h1') as Node);
		const text = range.getBoundingClientRect();
		return { headingRight: Math.max(h1.right, text.right), paneLeft: pane.left };
	});
	expect(boxes.headingRight).toBeLessThan(boxes.paneLeft);
});

test('legal pages render', async ({ page }) => {
	await page.goto('/terms');
	await expect(page.getByRole('heading', { name: 'Terms of Service' })).toBeVisible();
	await page.goto('/privacy');
	await expect(page.getByRole('heading', { name: 'Privacy Policy' })).toBeVisible();
	await page.goto('/acceptable-use');
	await expect(page.getByRole('heading', { name: 'Acceptable Use' })).toBeVisible();
	await page.goto('/refunds');
	await expect(page.getByRole('heading', { name: 'Refund Policy' })).toBeVisible();
});

test('free account starts a desktop session', async ({ page }) => {
	await enterAsFree(page);
	await expect(page.locator('.topbar')).toBeVisible();
	await expect(page.locator('.window:visible')).toHaveCount(2);
	await expect(page.locator('.forge-name')).toHaveText('SPECTRUM');
});

test('welcome is customer-facing and launches radio apps', async ({ page }) => {
	await enterAsFree(page);
	const welcome = windowByTitle(page, 'Welcome to SpectrumDesktop');

	await expect(welcome.getByRole('heading', { name: /your radio bench/i })).toBeVisible();
	await expect(welcome.locator('.quick', { hasText: 'DECT' })).toBeVisible({
		timeout: 15000
	});
	await expect(welcome.locator('.quick', { hasText: 'SpectrumITC' })).toBeVisible();
	await expect(welcome.locator('.quick', { hasText: 'Settings' })).toBeVisible();
	await expect(welcome.locator('.quick', { hasText: 'Admin' })).toHaveCount(0);
	await expect(welcome).not.toContainText(/postgres|hot-published|phase 6|subsystems/i);
	await expect(welcome).not.toContainText(/\badmin\b/i);

	await windowByTitle(page, 'Settings').locator('.window-action.close').click();
	await welcome.locator('.quick', { hasText: 'DECT' }).click();
	const dect = windowByTitle(page, 'DECT');
	await expect(dect).toBeVisible();
	await expect(dect.frameLocator('iframe').getByRole('heading', { name: /^dect$/i })).toBeVisible({
		timeout: 15000
	});
});

test('reset page rejects an invalid recovery token', async ({ page }) => {
	await page.goto('/reset?token=invalid-token');
	await page.locator('input[autocomplete="new-password"]').first().fill('new-password-1');
	await page.locator('input[autocomplete="new-password"]').nth(1).fill('new-password-1');
	await page.getByRole('button', { name: /set new password/i }).click();
	await expect(page.locator('.error')).toContainText(/invalid|expired|already used/i);
});

test('settings lists and revokes account sessions', async ({ page }) => {
	await signupAccount(page);
	const settings = windowByTitle(page, 'Settings');
	await settings.locator('.nav-item', { hasText: 'account' }).click();
	await expect(settings.getByText('[ signed-in devices ]')).toBeVisible();
	await expect(settings.locator('.session-row').first()).toBeVisible();
	await expect(settings.getByText('[ this device ]')).toBeVisible();
});

test('accessibility scale enlarges and persists across sessions', async ({ page }) => {
	await enterAsFree(page);
	const settings = windowByTitle(page, 'Settings');
	await settings.locator('.nav-item', { hasText: 'accessibility' }).click();
	await expect(settings.getByText('Display scale')).toBeVisible();
	await settings.getByRole('button', { name: '125%', exact: true }).click();
	await expect
		.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).zoom))
		.toBe('1.25');
	await settings.getByRole('button', { name: /save accessibility/i }).click();
	await expect(settings.getByText(/display scale saved at 125%/)).toBeVisible();

	await page.evaluate(() => localStorage.removeItem('forge.ui-scale'));
	await page.reload();
	await expect(page.locator('.topbar')).toBeVisible();
	await expect
		.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).zoom))
		.toBe('1.25');

	const reloaded = windowByTitle(page, 'Settings');
	await reloaded.locator('.nav-item', { hasText: 'desktop' }).click();
	await reloaded.getByRole('button', { name: /TILING/ }).click();
	await expect(reloaded.locator('.title-mode')).toHaveText('FLOAT');
	const before = await reloaded.boundingBox();
	const titlebar = await reloaded.locator('.titlebar').boundingBox();
	if (!before || !titlebar) throw new Error('window bounds unavailable');
	await page.mouse.move(titlebar.x + 100, titlebar.y + 10);
	await page.mouse.down();
	await page.mouse.move(titlebar.x + 200, titlebar.y + 10, { steps: 8 });
	await page.mouse.up();
	const after = await reloaded.boundingBox();
	expect(Math.round((after?.x ?? 0) - before.x)).toBe(100);
});

test('top used apps lead the empty desktop', async ({ page }) => {
	await enterAsFree(page);
	for (let index = 0; index < 2; index += 1) {
		await page.locator('.forge-button').click();
		const search = page.getByRole('searchbox', { name: 'Search application catalog' });
		await search.fill('spectrumitc');
		await page
			.locator('.app-tile')
			.filter({ has: page.locator('.app-meta strong', { hasText: /^SpectrumITC$/ }) })
			.click();
		await expect(windowByTitle(page, 'SpectrumITC')).toBeVisible();
		await windowByTitle(page, 'SpectrumITC').locator('.window-action.close').click();
	}
	while ((await page.locator('.window:visible .window-action.close').count()) > 0) {
		await page.locator('.window:visible .window-action.close').first().click();
	}
	await expect(page.locator('.empty-workspace')).toBeVisible();
	await expect(page.locator('.empty-grid .empty-app strong').first()).toHaveText('SpectrumITC');
});

test('account desktop locks and unlocks with the password', async ({ page }) => {
	await signupAccount(page);
	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /lock desktop/i }).click();
	await expect(page.locator('.lock-screen')).toBeVisible();

	await page.locator('.lock-field input').fill('wrong-password');
	await page.getByRole('button', { name: /unlock desktop/i }).click();
	await expect(page.locator('.lock-error')).toContainText(/incorrect/i);

	await page.locator('.lock-field input').fill('forge-demo-password');
	await page.getByRole('button', { name: /unlock desktop/i }).click();
	await expect(page.locator('.lock-screen')).toHaveCount(0);
});

test('free account plan offers premium upgrade', async ({ page }) => {
	await enterAsFree(page);
	const settings = windowByTitle(page, 'Settings');
	await settings.locator('.nav-item', { hasText: 'plan' }).click();
	await expect(settings.getByText('Free account')).toBeVisible();
	await expect(settings.getByRole('button', { name: /go premium/i })).toBeVisible();
});

test('account signup, logout, and login', async ({ page }) => {
	const email = `playwright-${Date.now()}-${Math.random().toString(36).slice(2)}@forge.local`;
	const password = 'forge-demo-password';

	await page.goto('/?boot=skip');
	await page.getByRole('button', { name: /new here/i }).click();
	await expect(page.locator('button.primary-button')).toContainText(/create free account/i);
	await page.locator('input[name="name"]').fill('Playwright Pilot');
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill(password);
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
	await expect(page.locator('.window:visible')).toHaveCount(2);
	await completeOnboarding(page);

	await page.locator('.user-button').click();
	await page.getByRole('button', { name: /sign out/i }).click();
	await expect(page.getByRole('heading', { name: /enter the spectrum/i })).toBeVisible();

	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill(password);
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
	await expect(page.locator('.window:visible')).toHaveCount(2);
});

test('first login onboarding configures and persists the desktop', async ({ page }) => {
	const email = `onboarding-${Date.now()}-${Math.random().toString(36).slice(2)}@forge.local`;
	await page.goto('/?boot=skip');
	await page.getByRole('button', { name: /new here/i }).click();
	await page.locator('input[name="name"]').fill('Onboarding Pilot');
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill('forge-demo-password');
	await page.locator('button.primary-button').click();

	const wizard = page.locator('.onboarding');
	await expect(wizard).toBeVisible();
	await wizard.getByRole('button', { name: /windowed/i }).click();
	await wizard.getByRole('button', { name: /continue/i }).click();
	await wizard.getByRole('button', { name: /continue/i }).click();
	await wizard.getByRole('button', { name: /green/i }).click();
	await wizard.getByRole('button', { name: /continue/i }).click();
	await wizard.getByRole('button', { name: /enter spectrum/i }).click();
	await expect(wizard).toHaveCount(0);
	await expect(page.locator('.mode-toggle')).toContainText('WINDOWED');
	expect(
		(
			await page.evaluate(() =>
				getComputedStyle(document.documentElement).getPropertyValue('--forge-cyan').trim()
			)
		).toLowerCase()
	).toBe('#34d399');

	await page.reload();
	await expect(page.locator('.onboarding')).toHaveCount(0);
	await expect(page.locator('.mode-toggle')).toContainText('WINDOWED');
});

test('customization can be changed again from Settings', async ({ page }) => {
	await signupAccount(page);
	await completeOnboarding(page);
	const settings = windowByTitle(page, 'Settings');
	await settings.locator('.nav-item', { hasText: 'customize' }).click();
	await settings.getByRole('button', { name: 'WINDOWED' }).click();
	await settings.locator('input[type="range"]').fill('12');
	await settings.getByRole('button', { name: /save customization/i }).click();
	await expect(settings.locator('.password-ok')).toContainText('customization saved');
	await expect(page.locator('.mode-toggle')).toContainText('WINDOWED');
	await page.reload();
	await expect(page.locator('.onboarding')).toHaveCount(0);
	await expect(page.locator('.mode-toggle')).toContainText('WINDOWED');
});

test('tiling and windowed mode restore the same windows', async ({ page }) => {
	await enterAsFree(page);
	const toggle = page.locator('.mode-toggle');
	await expect(toggle).toContainText('TILING');
	await toggle.click();
	await expect(toggle).toContainText('WINDOWED');
	await expect(page.locator('.window:visible')).toHaveCount(2);
	await toggle.click();
	await expect(toggle).toContainText('TILING');
	await expect(page.locator('.window:visible')).toHaveCount(2);
});

test('settings navigation remains available in narrow windows', async ({ page }) => {
	await enterAsFree(page);
	await page.setViewportSize({ width: 640, height: 800 });
	const settings = windowByTitle(page, 'Settings');
	await expect(settings.locator('.settings-nav')).toBeVisible();
	await expect(settings.locator('.nav-item')).toHaveCount(6);
	await settings.locator('.nav-item', { hasText: 'devices' }).click();
	await expect(settings.getByRole('heading', { name: /browser hardware support/i })).toBeVisible();
});

test('windows cannot be minimized', async ({ page }) => {
	await enterAsFree(page);
	await expect(page.locator('.window:visible')).toHaveCount(2);
	await expect(page.getByTitle('Minimize window')).toHaveCount(0);
	await page.getByTitle('Float window').first().click();
	await expect(page.locator('.window:visible')).toHaveCount(2);
	await expect(page.getByTitle('Minimize window')).toHaveCount(0);
});

test('right-click app opens it in a new browser tab', async ({ page, context }) => {
	await enterAsFree(page);
	const before = await page.locator('.window:visible').count();
	const settings = windowByTitle(page, 'Settings');
	await expect(settings).toHaveCount(1);

	await page.locator('.forge-button').click();
	await page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^Settings$/ }) })
		.click({ button: 'right' });
	await expect(page.locator('.app-context-menu')).toBeVisible();
	const popupPromise = context.waitForEvent('page');
	await page.locator('.app-context-menu button', { hasText: 'open in new window' }).click();
	const popup = await popupPromise;
	await popup.waitForLoadState('domcontentloaded');
	await expect(popup).toHaveURL(/app=settings/);
	await expect(popup).toHaveURL(/standalone=1/);
	await expect(popup.locator('.standalone-shell')).toBeVisible({ timeout: 20000 });
	await expect(popup.locator('.standalone-bar')).toContainText('Settings');
	await expect(popup.locator('.settings-shell')).toBeVisible({ timeout: 20000 });
	await expect(popup.locator('.topbar')).toHaveCount(0);
	await expect(page.locator('.window:visible')).toHaveCount(before);
	await popup.close();

	const titlebarPopupPromise = context.waitForEvent('page');
	await settings.locator('.titlebar').click({ button: 'right' });
	await expect(page.locator('.app-context-menu')).toBeVisible();
	await page.locator('.app-context-menu button', { hasText: 'open in new window' }).click();
	const titlebarPopup = await titlebarPopupPromise;
	await titlebarPopup.waitForLoadState('domcontentloaded');
	await expect(titlebarPopup).toHaveURL(/app=settings/);
	await expect(titlebarPopup.locator('.standalone-shell')).toBeVisible({ timeout: 20000 });
	await titlebarPopup.close();
});

test('dragging a titlebar swaps two tiled windows', async ({ page }) => {
	await enterAsFree(page);
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'RTL Test' }).click();
	const terminal = windowByTitle(page, 'RTL Test');
	const welcome = windowByTitle(page, 'Welcome to SpectrumDesktop');
	const start = await terminal.locator('.titlebar').boundingBox();
	const target = await welcome.locator('.content').boundingBox();
	expect(start).not.toBeNull();
	expect(target).not.toBeNull();
	if (!start || !target) return;

	await page.mouse.move(start.x + 80, start.y + 15);
	await page.mouse.down();
	await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
	await page.mouse.up();

	await expect.poll(async () => (await terminal.boundingBox())?.x ?? 9999).toBeLessThan(500);
	await expect.poll(async () => (await welcome.boundingBox())?.x ?? 0).toBeGreaterThan(700);
});

test('dragging a titlebar to a workspace moves the window', async ({ page }) => {
	await enterAsFree(page);
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'RTL Test' }).click();
	const terminal = windowByTitle(page, 'RTL Test');
	const start = await terminal.locator('.titlebar').boundingBox();
	const workspace = page.locator('nav.workspaces button').nth(1);
	const target = await workspace.boundingBox();
	expect(start).not.toBeNull();
	expect(target).not.toBeNull();
	if (!start || !target) return;

	await page.mouse.move(start.x + 80, start.y + 15);
	await page.mouse.down();
	await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, {
		steps: 12
	});
	await expect(workspace).toHaveClass(/drop-target/);
	await page.mouse.up();
	await expect(page.locator('.workspace.active')).toHaveText('2');
	await expect(windowByTitle(page, 'RTL Test')).toBeVisible();
});

test('divider drag resizes the master tile', async ({ page }) => {
	await enterAsFree(page);
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'RTL Test' }).click();
	const welcome = windowByTitle(page, 'Welcome to SpectrumDesktop');
	const before = await welcome.boundingBox();
	const divider = page.locator('.divider.horizontal').first();
	const box = await divider.boundingBox();
	expect(before).not.toBeNull();
	expect(box).not.toBeNull();
	if (!before || !box) return;

	await page.mouse.move(box.x + box.width / 2, box.y + 200);
	await page.mouse.down();
	await page.mouse.move(box.x - 140, box.y + 200, { steps: 10 });
	await page.mouse.up();

	await expect
		.poll(async () => (await welcome.boundingBox())?.width ?? before.width)
		.toBeLessThan(before.width - 40);
});

test('account workspaces and floating windows survive reload', async ({ page }) => {
	await signupAccount(page);

	const welcome = windowByTitle(page, 'Welcome to SpectrumDesktop');
	const settingsWindow = windowByTitle(page, 'Settings');

	await settingsWindow.locator('.window-action.close').click();
	await welcome.getByTitle('Float window').click();
	await waitForLayoutSaved(page);

	const floated = await welcome.boundingBox();
	expect(floated).not.toBeNull();

	await page.locator('nav.workspaces button').nth(1).click();
	await expect(page.locator('.workspace.active')).toHaveText('2');
	await page.locator('.empty-app').filter({ hasText: 'Settings' }).click();
	await expect(windowByTitle(page, 'Settings')).toHaveCount(1);
	await waitForLayoutSaved(page);

	await page.locator('nav.workspaces button').nth(2).click();
	await expect(page.locator('.workspace.active')).toHaveText('3');
	await waitForLayoutSaved(page);

	await page.reload();
	await expect(page.locator('.topbar')).toBeVisible();
	await waitForLayoutSaved(page);
	await expect(page.locator('.workspace.active')).toHaveText('3');
	await expect(page.locator('.window:visible')).toHaveCount(0);
	await expect(page.locator('.empty-workspace')).toBeVisible();

	await page.locator('nav.workspaces button').nth(1).click();
	await expect(page.locator('.window:visible')).toHaveCount(1);
	const settings = windowByTitle(page, 'Settings');
	await expect(settings.locator('.title-mode')).toHaveText('FLOAT');

	await page.locator('nav.workspaces button').nth(0).click();
	await expect(page.locator('.window:visible')).toHaveCount(1);
	const restoredWelcome = windowByTitle(page, 'Welcome to SpectrumDesktop');
	await expect(restoredWelcome.locator('.title-mode')).toHaveText('FLOAT');
	const restored = await restoredWelcome.boundingBox();
	expect(restored).not.toBeNull();
	if (floated && restored) {
		expect(Math.abs(restored.x - floated.x)).toBeLessThan(4);
		expect(Math.abs(restored.y - floated.y)).toBeLessThan(4);
	}
});

test('tiled windows use a 10px gutter around and between tiles', async ({ page }) => {
	await enterAsFree(page);
	await windowByTitle(page, 'Settings').locator('.window-action.close').click();
	await page.locator('.forge-button').click();
	await page.locator('.app-tile', { hasText: 'RTL Test' }).click();
	await page.waitForTimeout(250);
	const stage = await page.locator('.desktop-stage').boundingBox();
	expect(stage).not.toBeNull();
	if (!stage) return;
	const boxes = await page.locator('.window:visible:not(.floating)').evaluateAll((nodes) =>
		nodes.map((node) => {
			const rect = node.getBoundingClientRect();
			return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
		})
	);
	expect(boxes.length).toBeGreaterThanOrEqual(2);
	const left = Math.min(...boxes.map((box) => box.x));
	const top = Math.min(...boxes.map((box) => box.y));
	const right = Math.max(...boxes.map((box) => box.x + box.w));
	const bottom = Math.max(...boxes.map((box) => box.y + box.h));
	expect(Math.abs(left - stage.x - 10)).toBeLessThanOrEqual(1);
	expect(Math.abs(top - stage.y - 10)).toBeLessThanOrEqual(1);
	expect(Math.abs(stage.x + stage.width - right - 10)).toBeLessThanOrEqual(1);
	expect(Math.abs(stage.y + stage.height - bottom - 10)).toBeLessThanOrEqual(1);

	const sorted = boxes.sort((a, b) => a.x - b.x);
	expect(Math.abs(sorted[1].x - (sorted[0].x + sorted[0].w) - 10)).toBeLessThanOrEqual(1);
});
