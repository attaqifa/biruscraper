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

  await page.goto('/');
  const menu = page.getByRole('navigation', { name: 'Menu utama' });
  await menu.getByRole('button', { name: 'Materi' }).click();
  await expect(page.getByRole('heading', { name: 'Materi & tugas' })).toBeVisible();
  const course = page.getByRole('region', { name: 'Basis Data' });
  await expect(course.getByRole('heading', { level: 4 })).toHaveText(['Modul Praktikum Normalisasi', 'Bahan Praktikum', 'Kirim laporan praktikum']);
  await course.getByRole('button', { name: 'Cek tugas dalam file' }).click();
  await expect(course.getByText('Halaman 18')).toBeVisible();
  await expect(course.getByText('Kumpulkan laporan pengujian.', { exact: false })).toBeVisible();
  await expect(course.getByText('Tugas Moodle · Belum ada pengumpulan')).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), course.getByRole('button', { name: 'Unduh file' }).click()]);
  expect(download.suggestedFilename()).toBe('Praktikum.pdf');
  await course.getByRole('button', { name: 'Lihat file folder' }).click();
  await expect(course.getByText('Data praktikum.csv')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  const account = await menu.getByRole('button', { name: 'Akun' }).boundingBox();
  expect(account!.x + account!.width).toBeLessThanOrEqual(page.viewportSize()!.width - 10);
  await page.screenshot({ path: info.outputPath('course-library.png'), fullPage: true });
  await page.getByLabel('Mata kuliah').selectOption('moodle:12');
  await expect(page.getByText('Belum ada isi yang bisa dibuka', { exact: false })).toBeVisible();
  await expect(course).toHaveCount(0);
});
