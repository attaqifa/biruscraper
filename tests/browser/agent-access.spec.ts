import { expect, test } from '@playwright/test';
import type { Snapshot } from '../../web/app/model.ts';

test('cara pasang asisten AI baru tampil setelah kunci akses dibuat, lalu alamat terisi dan bisa disalin', async ({ page, context }, info) => {
  const data: Snapshot = { account: { connection: 'connected', sync: 'complete', last_attempt_at: null, last_complete_at: null },
    courses: [], assignments: [] };
  const token = 'birus_agent_' + 'a'.repeat(43);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.route('**/api/member', route => route.fulfill({ json: data }));
  await page.route('**/api/telegram-link', route => route.fulfill({ status: 404 }));
  await page.route('**/api/agent-token', route => route.request().method() === 'GET'
    ? route.fulfill({ json: { token: null } })
    : route.fulfill({ status: 201, json: { token, createdAt: '2026-12-03T03:00:00Z', expiresAt: '2027-01-02T03:00:00Z' } }));

  await page.goto('/?view=akun');
  const section = page.locator('.settings section', { has: page.getByRole('heading', { name: 'Akses asisten AI' }) });
  const apps = section.getByRole('group', { name: 'Pasang di aplikasi' });
  await expect(page.getByRole('heading', { name: 'Akses asisten AI', exact: true })).toBeVisible();
  await expect(section.locator('h2 img')).toHaveCount(3);
  await expect(section.getByRole('button', { name: 'Buat kunci akses' })).toBeVisible();
  await expect(apps).toHaveCount(0);
  await expect(section.locator('pre')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await section.screenshot({ path: info.outputPath('agent-empty.png') });

  await section.getByRole('button', { name: 'Buat kunci akses' }).click();
  await expect(section.getByText('Kunci akses tidak akan ditampilkan lagi.')).toBeVisible();
  await expect(apps.getByRole('button')).toHaveText(['Claude', 'Codex', 'Antigravity']);
  await expect(apps.getByRole('button', { name: 'Claude' })).toHaveAttribute('aria-pressed', 'true');
  await expect(section.locator('pre').first()).toHaveText(`${new URL(page.url()).origin}/api/mcp?key=${token}`);
  await expect(section.locator('pre').nth(1)).toContainText('claude mcp add --transport http --scope user biruscraper "');
  await section.getByRole('button', { name: 'Salin alamat konektor' }).click();
  await expect(section.getByRole('button', { name: 'Tersalin' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${new URL(page.url()).origin}/api/mcp?key=${token}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await section.screenshot({ path: info.outputPath('agent-issued.png') });

  await apps.getByRole('button', { name: 'Codex' }).click();
  await expect(apps.getByRole('button', { name: 'Codex' })).toHaveAttribute('aria-pressed', 'true');
  await expect(section.locator('pre')).toHaveCount(1);
  await expect(section.locator('pre')).toContainText(`BIRUS_AGENT_TOKEN=${token}`);
  await section.screenshot({ path: info.outputPath('agent-codex.png') });

  // Revoking the key takes the setup away again, since it no longer has a key to show.
  // It asks first; Escape backs out and puts focus back on the button.
  await section.getByRole('button', { name: 'Cabut kunci akses' }).click();
  await expect(section.getByRole('group', { name: 'Cabut kunci akses?' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(section.getByRole('button', { name: 'Cabut kunci akses' })).toBeFocused();
  await section.getByRole('button', { name: 'Cabut kunci akses' }).click();
  await section.getByRole('button', { name: 'Ya, cabut kunci' }).click();
  await expect(section.getByRole('button', { name: 'Buat kunci akses' })).toBeVisible();
  await expect(section.locator('pre')).toHaveCount(0);
});
