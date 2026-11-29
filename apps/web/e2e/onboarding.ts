import { expect, type Page } from '@playwright/test';

export async function completeOnboarding(page: Page, options?: { windowed?: boolean }) {
	const wizard = page.locator('.onboarding');
	try {
		await wizard.waitFor({ state: 'visible', timeout: 2500 });
	} catch {
		return;
	}
	if (options?.windowed) {
		await wizard.getByRole('button', { name: /windowed/i }).click();
	}
	await wizard.getByRole('button', { name: /continue/i }).click();
	await wizard.getByRole('button', { name: /continue/i }).click();
	await wizard.getByRole('button', { name: /continue/i }).click();
	await wizard.getByRole('button', { name: /enter spectrum/i }).click();
	await expect(wizard).toHaveCount(0);
}
