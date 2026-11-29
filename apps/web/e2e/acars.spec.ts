import { expect, test } from './test';
import { enterAsFree } from './free-account';
import { AcarsMessageDecoder } from '../../acars-app/acars.js';

test('ACARS parses a decoded ARINC-style frame', () => {
	const messages: Array<Record<string, unknown>> = [];
	const Decoder = AcarsMessageDecoder as unknown as new (options: {
		onMessage: (message: Record<string, unknown>) => void;
	}) => { byteReceived(byte: number): void };
	const decoder = new Decoder({ onMessage: (message) => messages.push(message) });
	const bytes = [
		0x16,
		0x16,
		0x01,
		0x4f,
		0x2e,
		0x56,
		0x51,
		0x2d,
		0x42,
		0x4b,
		0x56,
		0x15,
		0x51,
		0x30,
		0x36,
		0x02,
		...Array.from('S11AS71018').map((char) => char.charCodeAt(0)),
		0x03,
		0x8a,
		0xa3
	];
	for (const byte of bytes) decoder.byteReceived(byte);
	expect(messages).toHaveLength(1);
	expect(messages[0].address).toBe('VQ-BKV');
	expect(messages[0].label).toBe('Q0');
	expect(messages[0].text).toBe('S11AS71018');
});

test('ACARS loads with the default three channels', async ({ page }) => {
	await enterAsFree(page);
	await page.locator('.forge-button').click();
	const panel = page.locator('.launcher-panel');
	await expect(panel).toBeVisible();
	await panel.getByRole('searchbox', { name: 'Search application catalog' }).fill('ACARS');
	const tile = panel.locator('.app-tile').filter({ hasText: 'ACARS' });
	await expect(tile).toBeVisible();
	await tile.click();
	const frame = page.frameLocator('iframe');
	await expect(frame.locator('h1')).toHaveText('ACARS');
	await expect(frame.locator('#channels')).toHaveValue('131.525, 131.725, 131.825');
	await expect(frame.locator('#bias')).toBeChecked();
	await expect(frame.locator('#band')).toContainText('131.675 MHz');
	await expect(frame.locator('#status')).toHaveText('idle');
	await expect(frame.locator('#start')).toBeEnabled();
});
