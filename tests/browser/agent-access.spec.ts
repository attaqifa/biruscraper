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
    ? route.fulfill({ json: { keys: [] } })
    : route.request().postDataJSON().action === 'revoke' ? route.fulfill({ status: 204 })
    : route.fulfill({ status: 201, json: { token, createdAt: '2026-12-03T03:00:00Z', expiresAt: '2027-03-03T03:00:00Z' } }));

  await page.goto('/?view=akun');
  const section = page.locator('.settings section', { has: page.getByRole('heading', { name: 'Asisten AI' }) });
  const apps = section.getByRole('group', { name: '1. Pilih aplikasi' });
  await expect(page.getByRole('heading', { name: 'Asisten AI', exact: true })).toBeVisible();
  await expect(section.getByText('Belum terhubung')).toBeVisible();
  await page.screenshot({ path: info.outputPath('account-menu.png'), fullPage: true });
  await expect(section.getByRole('button', { name: 'Buat kunci Claude' })).toBeHidden();
  await section.getByRole('heading', { name: 'Asisten AI' }).click();
  await expect(section.getByRole('button', { name: 'Buat kunci Claude' })).toBeVisible();
  await expect(apps.getByRole('button')).toHaveText(['Claude', 'Codex', 'Antigravity']);
  await expect(section.locator('pre')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await section.screenshot({ path: info.outputPath('agent-empty.png') });

  await section.getByRole('button', { name: 'Buat kunci Claude' }).click();
  await expect(section.getByText('Kunci akses tidak akan ditampilkan lagi.')).toBeVisible();
  await expect(apps.getByRole('button', { name: 'Claude' })).toHaveAttribute('aria-pressed', 'true');
  await expect(section.locator('pre').first()).toHaveText(`${new URL(page.url()).origin}/api/mcp?key=${token}`);
  await expect(section.locator('pre').nth(1)).toContainText('claude mcp add --transport http --scope user biruscraper "');
  await section.getByRole('button', { name: 'Salin alamat konektor' }).click();
  await expect(section.getByRole('button', { name: 'Tersalin' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${new URL(page.url()).origin}/api/mcp?key=${token}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await section.screenshot({ path: info.outputPath('agent-issued.png') });

  // Each app gets its own key, and adding one leaves the other in place.
  await apps.getByRole('button', { name: 'Codex' }).click();
  await expect(apps.getByRole('button', { name: 'Codex' })).toHaveAttribute('aria-pressed', 'true');
  await expect(section.locator('pre')).toHaveCount(0);
  await section.getByRole('button', { name: 'Buat kunci Codex' }).click();
  await expect(section.locator('pre')).toHaveText(`codex mcp add biruscraper --url "${new URL(page.url()).origin}/api/mcp?key=${token}"`);
  await section.screenshot({ path: info.outputPath('agent-codex.png') });

  // Revoking a key takes its setup away again. It asks first; Escape backs out and puts focus back on the button.
  await expect(section.getByText('Kunci aktif: Claude, Codex')).toBeVisible();
  await section.getByRole('heading', { name: 'Kelola kunci Codex' }).click();
  // Replacing a key cuts the app off until the new key is installed, so it asks first too.
  await section.getByRole('button', { name: 'Ganti kunci Codex' }).click();
  await expect(section.getByRole('group', { name: 'Ganti kunci Codex?' })).toBeFocused();
  await page.keyboard.press('Escape');
  await section.screenshot({ path: info.outputPath('agent-manage.png') });
  const revoke = section.getByRole('button', { name: 'Cabut kunci Codex' });
  await revoke.click();
  await expect(section.getByRole('group', { name: 'Cabut kunci Codex?' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(revoke).toBeFocused();
  await revoke.click();
  await section.getByRole('button', { name: 'Ya, cabut kunci' }).click();
  await expect(section.getByRole('button', { name: 'Buat kunci Codex' })).toBeVisible();
  await expect(section.locator('pre')).toHaveCount(0);
  await apps.getByRole('button', { name: 'Claude' }).click();
  await section.getByRole('heading', { name: 'Kelola kunci Claude' }).click();
  await expect(section.getByRole('button', { name: 'Cabut kunci Claude' })).toBeVisible();
});
