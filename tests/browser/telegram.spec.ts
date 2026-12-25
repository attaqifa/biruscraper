import { expect, test } from '@playwright/test';
import type { Snapshot } from '../../web/app/model.ts';

test('pengingat Telegram ditautkan lewat tautan bot sekali pakai dan bisa diputuskan', async ({ page }, info) => {
  const data: Snapshot = { account: { connection: 'connected', sync: 'complete', last_attempt_at: null, last_complete_at: null },
    courses: [], assignments: [] };
  let linkedAt: string | null = null;
  const posts: unknown[] = [];
  await page.route('**/api/member', route => route.fulfill({ json: data }));
  await page.route('**/api/agent-token', route => route.fulfill({ json: { token: null } }));
  await page.route('**/api/telegram-link', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { linkedAt, bot: 'BiruTestBot' } });
    const input = route.request().postDataJSON();
    posts.push(input);
    if (input.action === 'unlink') { linkedAt = null; return route.fulfill({ status: 204 }); }
    return route.fulfill({ status: 201, json: { url: 'https://t.me/BiruTestBot?start=' + 'c'.repeat(43), expiresAt: '2026-12-03T03:10:00Z' } });
  });

  await page.goto('/?view=akun');
  const section = page.locator('.settings section', { has: page.getByRole('heading', { name: 'Pengingat Telegram' }) });
  await section.getByRole('heading', { name: 'Pengingat Telegram' }).click();
  await section.getByRole('button', { name: 'Hubungkan Telegram' }).click();
  const open = section.getByRole('link', { name: 'Buka Telegram' });
  await expect(open).toHaveAttribute('href', 'https://t.me/BiruTestBot?start=' + 'c'.repeat(43));
  await expect(open).toHaveAttribute('target', '_blank');
  await expect(section.getByText('berlaku sampai 3 Des 2026, 10.10 WIB')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await section.screenshot({ path: info.outputPath('telegram-link.png') });

  await section.getByRole('button', { name: 'Periksa status' }).click();
  await expect(section.getByRole('status')).toHaveText('Belum terhubung. Tekan Start di chat bot, lalu periksa lagi.');
  linkedAt = '2026-12-03T03:02:00Z';
  await section.getByRole('button', { name: 'Periksa status' }).click();
  await expect(section.getByText('Terhubung ke @BiruTestBot sejak 3 Des 2026, 10.02 WIB.', { exact: false })).toBeVisible();
  await section.screenshot({ path: info.outputPath('telegram-linked.png') });

  await section.getByRole('button', { name: 'Putuskan Telegram' }).click();
  expect(posts).toEqual([{ action: 'start' }]);
  await section.getByRole('button', { name: 'Ya, putuskan Telegram' }).click();
  await expect(section.getByRole('button', { name: 'Hubungkan Telegram' })).toBeVisible();
  expect(posts).toEqual([{ action: 'start' }, { action: 'unlink' }]);
});

test('bagian Telegram tersembunyi saat fitur belum diaktifkan', async ({ page }) => {
  const data: Snapshot = { account: { connection: 'connected', sync: 'complete', last_attempt_at: null, last_complete_at: null },
    courses: [], assignments: [] };
  await page.route('**/api/member', route => route.fulfill({ json: data }));
  await page.route('**/api/agent-token', route => route.fulfill({ json: { token: null } }));
  await page.route('**/api/telegram-link', route => route.fulfill({ status: 404 }));
  await page.goto('/?view=akun');
  await expect(page.getByRole('heading', { name: 'Tampilan' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pengingat Telegram' })).toHaveCount(0);
});
