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

test('public changelog shows new entries, hides hidden rows, and remembers seen state', async ({
	page
}) => {
	const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	const oldKey = `test.changelog.old.${stamp}`;
	const newKey = `test.changelog.new.${stamp}`;
	const hiddenKey = `test.changelog.hidden.${stamp}`;
	const oldTitle = `E2E old update ${stamp}`;
	const newTitle = `E2E new update ${stamp}`;
	const hiddenTitle = `E2E hidden update ${stamp}`;

	try {
		sql(`
			INSERT INTO changelog_entries (kind, source_key, version, title, bullets, published_at)
			VALUES ('shell_release', '${oldKey}', 'e2e-old', '${oldTitle}', '["Initial public update."]'::jsonb, now() - interval '2 minutes')
		`);

		await enterAsFree(page, 'Changelog Pilot');
		await expect(page.locator('.topbar')).toBeVisible();

		sql(`
			INSERT INTO changelog_entries (kind, source_key, version, title, bullets, published_at)
			VALUES
				('app_update', '${newKey}', 'e2e-new', '${newTitle}', '["New public app update.", "Version e2e-new is live."]'::jsonb, now()),
				('shell_release', '${hiddenKey}', 'e2e-hidden', '${hiddenTitle}', '["Should never be public."]'::jsonb, now())
		`);
		sql(`UPDATE changelog_entries SET hidden_at = now() WHERE source_key = '${hiddenKey}'`);

		await page.reload();
		await expect(page.locator('.topbar')).toBeVisible();
		const changelogButton = page.locator('.icon-button[title="Changelog"]');
		await expect(changelogButton.locator('.changelog-dot')).toBeVisible({ timeout: 10000 });
		await changelogButton.click();
		const panel = page.locator('.changelog-panel');
		await expect(panel).toBeVisible();
		await expect(panel).toContainText(newTitle);
		await expect(panel).not.toContainText(hiddenTitle);
		await expect(changelogButton.locator('.changelog-dot')).toHaveCount(0);

		await page.reload();
		await expect(page.locator('.topbar')).toBeVisible();
		await expect(page.locator('.icon-button[title="Changelog"] .changelog-dot')).toHaveCount(0);
	} finally {
		try {
			sql(
				`DELETE FROM changelog_entries WHERE source_key IN ('${oldKey}','${newKey}','${hiddenKey}')`
			);
		} catch {
			void 0;
		}
	}
});
