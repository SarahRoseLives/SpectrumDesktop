import { execFileSync } from 'node:child_process';
import type { Browser, Page } from '@playwright/test';
import { expect, test } from './test';
import { completeOnboarding } from './onboarding';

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

async function openConnect(page: Page) {
	await page.locator('.forge-button').click();
	await page.getByRole('searchbox', { name: 'Search application catalog' }).fill('connect');
	await page
		.locator('.app-tile')
		.filter({ has: page.locator('.app-meta strong', { hasText: /^Connect$/ }) })
		.click();
	const app = page
		.locator('.window')
		.filter({ has: page.locator('.title', { hasText: 'Connect' }) })
		.frameLocator('iframe');
	await expect(app.getByRole('heading', { name: 'Spectrum Connect' })).toBeVisible({
		timeout: 15000
	});
	await expect(app.locator('#connection-status')).toContainText(/live|polling/, { timeout: 15000 });
	return app;
}

async function signupVerified(page: Page, email: string, name: string) {
	await page.goto('/?boot=skip');
	await page.getByRole('button', { name: /new here/i }).click();
	await page.locator('input[name="name"]').fill(name);
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill('forge-demo-password');
	await page.locator('button.primary-button').click();
	await expect(page.locator('.topbar')).toBeVisible();
	await completeOnboarding(page);
	sql(`UPDATE users SET email_verified_at = now() WHERE email = '${email}'`);
}

test('Connect groups, invitations, chat, and activity work across accounts', async ({
	browser,
	page
}) => {
	test.setTimeout(90_000);
	const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	const groupName = `E2E Connect ${stamp}`;
	const ownerEmail = `e2e-connect-owner-${stamp}@forge.local`;
	const memberEmail = `e2e-connect-member-${stamp}@forge.local`;
	const callsign = `E${Math.floor(100000 + Math.random() * 899999)}`;
	let secondContext: Awaited<ReturnType<Browser['newContext']>> | null = null;

	try {
		await page.goto('/?boot=skip');
		await page.getByRole('button', { name: /new here/i }).click();
		await page.locator('input[name="name"]').fill('Connect Owner');
		await page.locator('input[name="email"]').fill(ownerEmail);
		await page.locator('input[name="password"]').fill('forge-demo-password');
		await page.locator('button.primary-button').click();
		await expect(page.locator('.topbar')).toBeVisible();
		await completeOnboarding(page);
		sql(`UPDATE users SET email_verified_at = now() WHERE email = '${ownerEmail}'`);

		const owner = await openConnect(page);
		await owner.locator('#new-group').click();
		await owner.locator('input[name="name"]').fill(groupName);
		await owner
			.locator('textarea[name="description"]')
			.fill('Cross-account packet radio test group.');
		await owner.locator('select[name="visibility"]').selectOption('public');
		await owner.locator('#modal-body button[type="submit"]').click();
		const ownerCard = owner.locator('#view-groups .group-card', { hasText: groupName });
		await expect(ownerCard).toBeVisible({ timeout: 15000 });
		await ownerCard.getByRole('button', { name: /open/i }).click();
		await expect(owner.locator('#conversation-title')).toHaveText(groupName);

		secondContext = await browser.newContext({ baseURL: 'http://127.0.0.1:5173' });
		const memberPage = await secondContext.newPage();
		await memberPage.goto('/?boot=skip');
		await memberPage.getByRole('button', { name: /new here/i }).click();
		await memberPage.locator('input[name="name"]').fill('Connect Member');
		await memberPage.locator('input[name="email"]').fill(memberEmail);
		await memberPage.locator('input[name="password"]').fill('forge-demo-password');
		await memberPage.locator('button.primary-button').click();
		await expect(memberPage.locator('.topbar')).toBeVisible();
		await completeOnboarding(memberPage);
		sql(`UPDATE users SET email_verified_at = now() WHERE email = '${memberEmail}'`);

		const member = await openConnect(memberPage);
		await member.locator('[data-view="discover"]').click();
		await member.locator('#group-search').fill(groupName);
		const discoverCard = member.locator('#view-discover .group-card', { hasText: groupName });
		await expect(discoverCard).toBeVisible({ timeout: 15000 });
		await discoverCard.getByRole('button', { name: /join/i }).click();
		const joinedCard = member.locator('#view-groups .group-card', { hasText: groupName });
		await expect(joinedCard).toBeVisible({ timeout: 15000 });
		await joinedCard.getByRole('button', { name: /open/i }).click();
		await expect(member.locator('#conversation-title')).toHaveText(groupName);

		await owner.locator('#message-body').fill('Hello from the Connect owner.');
		await owner.locator('#message-send').click();
		await expect(member.locator('#message-list')).toContainText('Hello from the Connect owner.', {
			timeout: 15000
		});

		await member.locator('#message-body').fill('Member received the live message.');
		await member.locator('#message-send').click();
		await expect(owner.locator('#message-list')).toContainText(
			'Member received the live message.',
			{
				timeout: 15000
			}
		);

		await owner.locator('[data-view="profile"]').click();
		await owner.locator('#profile-callsign').fill(callsign);
		await owner.locator('#profile-grid').fill('FN31pr');
		await owner.locator('#share-satellite').check();
		await owner.getByRole('button', { name: /save profile/i }).click();
		await expect(owner.locator('#profile-state')).toContainText('saved', { timeout: 10000 });
		await expect(owner.locator('#identity-callsign')).toContainText(callsign);

		await owner.locator('[data-view="activity"]').click();
		await expect(owner.locator('#group-activity')).toContainText('Joined the group', {
			timeout: 15000
		});
	} finally {
		try {
			if (secondContext) await secondContext.close();
			const emails = `'${ownerEmail}','${memberEmail}'`;
			sql(`
				DELETE FROM connect_events
				WHERE scope_id IN (
					SELECT id FROM connect_groups WHERE owner_id IN (SELECT id FROM users WHERE email IN (${emails}))
				)
				OR scope_id IN (SELECT id FROM users WHERE email IN (${emails}))
			`);
			sql(
				`DELETE FROM connect_activity WHERE user_id IN (SELECT id FROM users WHERE email IN (${emails}))`
			);
			sql(`DELETE FROM users WHERE email IN (${emails})`);
		} catch {
			void 0;
		}
	}
});

test('Connect private groups stay hidden and redeem single-use invites', async ({
	browser,
	page
}) => {
	test.setTimeout(90_000);
	const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	const groupName = `E2E Private ${stamp}`;
	const ownerEmail = `e2e-private-owner-${stamp}@forge.local`;
	const memberEmail = `e2e-private-member-${stamp}@forge.local`;
	let secondContext: Awaited<ReturnType<Browser['newContext']>> | null = null;

	try {
		await signupVerified(page, ownerEmail, 'Private Owner');
		const owner = await openConnect(page);
		await owner.locator('#new-group').click();
		await owner.locator('input[name="name"]').fill(groupName);
		await owner.locator('textarea[name="description"]').fill('Invite-only test group.');
		await owner.locator('select[name="visibility"]').selectOption('private');
		await owner.locator('#modal-body button[type="submit"]').click();
		const card = owner.locator('#view-groups .group-card', { hasText: groupName });
		await expect(card).toBeVisible({ timeout: 15000 });
		await card.getByRole('button', { name: /settings/i }).click();
		await owner.getByRole('button', { name: /create invite/i }).click();
		const tokenNode = owner.locator('.invite-token').first();
		await expect(tokenNode).toBeVisible({ timeout: 10000 });
		const token = (await tokenNode.textContent())?.trim() ?? '';
		expect(token.length).toBeGreaterThan(20);

		secondContext = await browser.newContext({ baseURL: 'http://127.0.0.1:5173' });
		const memberPage = await secondContext.newPage();
		await signupVerified(memberPage, memberEmail, 'Private Member');
		const member = await openConnect(memberPage);
		await member.locator('[data-view="discover"]').click();
		await member.locator('#group-search').fill(groupName);
		await memberPage.waitForTimeout(800);
		await expect(member.locator('#view-discover .group-card', { hasText: groupName })).toHaveCount(
			0
		);

		await member.locator('#invite-code').fill(token);
		await member.locator('#invite-form button[type="submit"]').click();
		await expect(member.locator('#conversation-title')).toHaveText(groupName, { timeout: 15000 });
	} finally {
		try {
			if (secondContext) await secondContext.close();
			const emails = `'${ownerEmail}','${memberEmail}'`;
			sql(`
				DELETE FROM connect_events
				WHERE scope_id IN (
					SELECT id FROM connect_groups WHERE owner_id IN (SELECT id FROM users WHERE email IN (${emails}))
				)
				OR scope_id IN (SELECT id FROM users WHERE email IN (${emails}))
			`);
			sql(
				`DELETE FROM connect_activity WHERE user_id IN (SELECT id FROM users WHERE email IN (${emails}))`
			);
			sql(`DELETE FROM users WHERE email IN (${emails})`);
		} catch {
			void 0;
		}
	}
});
