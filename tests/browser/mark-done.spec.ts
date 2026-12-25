import { expect, test, type Page } from '@playwright/test';
import type { Snapshot } from '../../web/app/model.ts';

const now = '2026-11-30T03:00:00Z';

async function open(page: Page) {
  const base = { course_key: 'moodle:10', grading_text: null, due_text: null, checked_at: now };
  const data: Snapshot = {
    account: { connection: 'connected', sync: 'complete', last_attempt_at: now, last_complete_at: now },
    courses: [{ course_key: 'moodle:10', name: 'Basis Data', state: 'complete', checked_at: now, last_complete_at: now }],
    assignments: [{ ...base, id: '1', title: 'Laporan kertas', submission: 'not_submitted', due_at: '2026-11-10T03:00:00Z' },
      { ...base, id: '2', title: 'Laporan Moodle', submission: 'submitted', due_at: '2026-11-30T01:00:00Z' }],
  };
  const sent: unknown[] = [];
  const server = { fail: false };
  await page.route('**/api/member', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: data });
    if (server.fail) return route.fulfill({ status: 503, json: { error: 'Layanan anggota belum tersedia.' } });
    const input = route.request().postDataJSON();
    sent.push(input);
    data.assignments[0].marked_at = input.done ? now : null;
    return route.fulfill({ status: 204 });
  });
  await page.route('**/api/assignment?*', route => route.fulfill({ json: { instructions: 'Kumpulkan di kelas.', attachments: [] } }));
  await page.route('**/api/course-content?*', route => route.fulfill({ json: { sections: [{ id: '1', title: 'Topik 1', href: null, hints: [], embedded: [],
    items: [{ id: '1', kind: 'assign', title: 'Laporan kertas', href: 'https://lmsslc.polinema.ac.id/mod/assign/view.php?id=1', hints: [], embedded: [] }] }] } }));
  await page.clock.setFixedTime(new Date(now));
  await page.goto('/');
  return { data, sent, server };
}
// Its deadline is 20 days old, so the overdue list waits folded; the count above the agenda opens it.
async function openTask(page: Page) {
  const task = page.getByRole('button', { name: 'Laporan kertas' });
  await expect(page.locator('.overdue > summary')).toContainText('Lewat tenggat');
  await expect(task).toBeHidden();
  await page.getByRole('button', { name: '1 Lewat tenggat' }).click();
  await task.click();
}
const holdButton = (page: Page) => page.getByRole('button', { name: /^(Tandai selesai|Tahan sebentar)$/ });

test('menahan tombol menandai tugas selesai, mengetuk tidak, dan tandanya bisa dibatalkan', async ({ page }, info) => {
  const { sent } = await open(page);
  const panel = page.getByRole('region', { name: 'Tugas dan kuis' });
  await openTask(page);
  await expect(holdButton(page)).toHaveText('Tandai selesai');
  await panel.screenshot({ path: info.outputPath('before.png') });
  await holdButton(page).click();
  await expect(holdButton(page)).toHaveText('Tahan sebentar');
  await holdButton(page).click({ delay: 300 });
  await page.waitForTimeout(900);
  expect(sent).toEqual([]);
  await panel.screenshot({ path: info.outputPath('tapped.png') });

  await holdButton(page).click({ delay: 1200 });
  await expect(panel.locator('.overdue')).toHaveCount(0);
  await expect(page.getByText('Tidak ada tenggat sampai 7 hari ke depan.', { exact: true })).toBeVisible();
  expect(sent).toEqual([{ action: 'mark', id: '1', done: true }]);
  const done = panel.locator('.sent-group');
  await done.getByRole('heading', { name: 'Selesai' }).click();
  await expect(done.getByText('Ditandai selesai')).toBeVisible(); // Kept although its deadline is 20 days old.
  await done.getByRole('button', { name: 'Laporan Moodle' }).click();
  await expect(done.getByText('Kumpulkan di kelas.')).toBeVisible();
  await expect(done.getByRole('button', { name: /tanda/ })).toHaveCount(0); // Moodle already knows; nothing to mark.
  await done.getByRole('button', { name: 'Laporan Moodle' }).click();
  await done.getByRole('button', { name: 'Laporan kertas' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await panel.screenshot({ path: info.outputPath('after.png') });

  await done.getByRole('button', { name: 'Batalkan tanda selesai' }).click();
  await panel.locator('.overdue > summary').click();
  await expect(panel.locator('.overdue').getByText('Belum dikirim', { exact: true })).toBeVisible();
  expect(sent.at(-1)).toEqual({ action: 'mark', id: '1', done: false });
});

test('keyboard bisa menahan tombol dan kegagalan menyimpan diberitahukan di tempat', async ({ page }) => {
  const { sent, server } = await open(page);
  const panel = page.getByRole('region', { name: 'Tugas dan kuis' });
  await openTask(page);
  await holdButton(page).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await page.waitForTimeout(900);
  expect(sent).toEqual([]);
  server.fail = true;
  await page.keyboard.press('Enter', { delay: 1100 });
  await expect(panel.getByRole('alert')).toHaveText('Belum tersimpan. Coba lagi.');
  server.fail = false;
  await holdButton(page).focus();
  await page.keyboard.press('Space', { delay: 1100 });
  await expect(panel.locator('.overdue')).toHaveCount(0);
  expect(sent).toHaveLength(1);
});

test('Materi memakai tanda yang sama, dan status Moodle menang setelah tugas terkirim', async ({ page }) => {
  const { data } = await open(page);
  await page.goto('/?view=materi');
  const picker = page.getByRole('group', { name: 'Mata kuliah' });
  await expect(picker).toContainText('1 belum dikirim');
  await page.getByRole('button', { name: 'Detail tugas' }).click();
  await holdButton(page).click({ delay: 1200 });
  await expect(page.locator('.material-task')).toContainText('Ditandai selesai');
  await expect(page.getByRole('button', { name: 'Batalkan tanda selesai' })).toBeVisible(); // Letting go does not undo it.
  await expect(picker).not.toContainText('belum dikirim');
  data.assignments[0].submission = 'submitted';
  await page.reload();
  await expect(page.locator('.material-task')).toContainText('Sudah dikirim');
});
