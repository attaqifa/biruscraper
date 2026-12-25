import { expect, test } from '@playwright/test';
import type { Snapshot } from '../../web/app/model.ts';

test('materi kelas mengikuti urutan topik dan menemukan instruksi di halaman terakhir', async ({ page }, info) => {
  const now = '2026-12-02T01:00:00Z';
  const data: Snapshot = {
    account: { connection: 'connected', sync: 'complete', last_complete_at: now, last_attempt_at: now },
    courses: [{ course_key: 'moodle:10', name: 'Basis Data', state: 'complete', checked_at: now, last_complete_at: now },
      { course_key: 'moodle:12', name: 'Pemrograman Web', state: 'complete', checked_at: now, last_complete_at: now }],
    assignments: [{ id: '31', course_key: 'moodle:10', title: 'Kirim laporan praktikum', submission: 'not_submitted',
      due_at: null, due_text: null, grading_text: null, checked_at: now }],
  };
  const moodle = 'https://lmsslc.polinema.ac.id';
  await page.route('**/api/member', route => route.fulfill({ json: data }));
  await page.route('**/api/course-content?*', route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get('course') === '12') return route.fulfill({ json: { sections: [] } });
    if (query.get('mode') === 'scan') return route.fulfill({ json: { coverage: 'Diperiksa 18 halaman.',
      hints: [{ location: 'Halaman 18', text: 'Tugas akhir\nKumpulkan laporan pengujian.' }] } });
    if (query.has('file')) return route.fulfill({ headers: { 'content-disposition': "attachment; filename*=UTF-8''Praktikum.pdf" }, body: 'pdf fixture' });
    if (query.get('item') === '42') return route.fulfill({ json: { hints: [], embedded: [], files: [{ id: 'lampiran', name: 'Data praktikum.csv' }] } });
    return route.fulfill({ json: { sections: [{ id: 'section-4', title: 'Pertemuan 4 · Normalisasi', hints: [], embedded: [], href: null, items: [
      { id: '30', title: 'Modul Praktikum Normalisasi', kind: 'resource', href: moodle + '/mod/resource/view.php?id=30', hints: [], embedded: [] },
      { id: '42', title: 'Bahan Praktikum', kind: 'folder', href: moodle + '/mod/folder/view.php?id=42', hints: [], embedded: [] },
      { id: '31', title: 'Kirim laporan praktikum', kind: 'assign', href: moodle + '/mod/assign/view.php?id=31', hints: [], embedded: [] },
    ] }] } });
  });

  const picker = page.getByRole('group', { name: 'Mata kuliah' });
  await page.goto('/');
  const menu = page.getByRole('navigation', { name: 'Menu utama' });
  await menu.getByRole('link', { name: 'Materi' }).click();
  await expect(page.getByRole('heading', { name: 'Materi & tugas' })).toBeVisible();
  const course = page.getByRole('region', { name: 'Basis Data' });
  await expect(course.getByRole('heading', { level: 4 })).toHaveText(['Modul Praktikum Normalisasi', 'Bahan Praktikum', 'Kirim laporan praktikum']);
  await course.getByRole('button', { name: 'Cek tugas dalam file' }).click();
  await expect(course.getByText('Halaman 18')).toBeVisible();
  await expect(course.getByText('Kumpulkan laporan pengujian.', { exact: false })).toBeVisible();
  await expect(course.locator('.material-task .status')).toHaveText('Belum dikirim');
  const [download] = await Promise.all([page.waitForEvent('download'), course.getByRole('button', { name: 'Unduh file' }).click()]);
  expect(download.suggestedFilename()).toBe('Praktikum.pdf');
  await course.getByRole('button', { name: 'Lihat file folder' }).click();
  await expect(course.getByText('Data praktikum.csv')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  const account = await menu.getByRole('link', { name: 'Akun' }).boundingBox();
  expect(account!.x + account!.width).toBeLessThanOrEqual(page.viewportSize()!.width - 10);
  await page.screenshot({ path: info.outputPath('course-library.png'), fullPage: true });
  await expect(picker.getByRole('button', { name: 'Basis Data 1 belum dikirim' })).toHaveAttribute('aria-pressed', 'true');
  await picker.getByRole('button', { name: 'Pemrograman Web' }).click();
  await expect(page.getByText('Belum ada isi yang bisa dibuka', { exact: false })).toBeVisible();
  await expect(course).toHaveCount(0);
});
test('topik Materi terlipat, kecuali yang masih punya tugas belum dikirim', async ({ page }) => {
  const now = '2026-12-02T01:00:00Z';
  const data: Snapshot = {
    account: { connection: 'connected', sync: 'complete', last_complete_at: now, last_attempt_at: now },
    courses: [{ course_key: 'moodle:10', name: 'Basis Data', state: 'complete', checked_at: now, last_complete_at: now }],
    assignments: [{ id: '3', course_key: 'moodle:10', title: 'Tugas 3', submission: 'not_submitted', due_at: null, due_text: null, grading_text: null, checked_at: now }],
  };
  const entry = (id: string, kind: string, title: string) => ({ id, kind, title, href: null, hints: [], embedded: [] });
  await page.route('**/api/member', route => route.fulfill({ json: data }));
  await page.route('**/api/course-content?*', route => route.fulfill({ json: { sections: ['1', '2', '3'].map(n => ({ id: n, title: 'Pertemuan ' + n, href: null, hints: [], embedded: [],
    items: [entry('1' + n, 'resource', 'Modul ' + n), entry(n, 'assign', 'Tugas ' + n)] })) } }));
  await page.goto('/?view=materi');
  const course = page.getByRole('region', { name: 'Basis Data' });
  await expect(course.getByText('Modul 3')).toBeVisible();
  await expect(course.locator('summary').nth(2)).toContainText('1 belum dikirim');
  await expect(course.getByText('Modul 1')).toBeHidden();
  await course.getByText('Pertemuan 1').click();
  await expect(course.getByText('Modul 1')).toBeVisible();
});

test('setiap halaman punya URL sendiri sehingga tautan dan tombol kembali bekerja', async ({ page }) => {
  const now = '2026-12-02T01:00:00Z';
  const data: Snapshot = {
    account: { connection: 'connected', sync: 'complete', last_complete_at: now, last_attempt_at: now },
    courses: [{ course_key: 'moodle:10', name: 'Basis Data', state: 'complete', checked_at: now, last_complete_at: now },
      { course_key: 'moodle:12', name: 'Pemrograman Web', state: 'complete', checked_at: now, last_complete_at: now }],
    assignments: [],
  };
  await page.route('**/api/member', route => route.fulfill({ json: data }));
  await page.route('**/api/course-content?*', route => route.fulfill({ json: { sections: [] } }));

  const picker = page.getByRole('group', { name: 'Mata kuliah' });
  await page.goto('/?view=materi&course=12');
  await expect(page.getByRole('heading', { name: 'Materi & tugas' })).toBeVisible();
  await expect(picker.getByRole('button', { name: 'Pemrograman Web' })).toHaveAttribute('aria-pressed', 'true');
  await picker.getByRole('button', { name: 'Basis Data' }).click();
  await expect(page).toHaveURL(/view=materi&course=10$/);
  const menu = page.getByRole('navigation', { name: 'Menu utama' });
  await menu.getByRole('link', { name: 'Akademik' }).click();
  await expect(page).toHaveURL(/\?view=akademik$/);
  await expect(page).toHaveTitle('Akademik · Biruscraper');
  await expect(menu.getByRole('link', { name: 'Materi' })).toHaveAttribute('href', '?view=materi');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Materi & tugas' })).toBeVisible();
  await expect(picker.getByRole('button', { name: 'Basis Data' })).toHaveAttribute('aria-pressed', 'true');
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Akademik', level: 1 })).toBeVisible();
  await menu.getByRole('link', { name: 'Agenda' }).click();
  await expect(page).toHaveURL(/:3104\/$/);
});
