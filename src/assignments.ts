import { load } from 'cheerio';
import { CampusError, compact, MOODLE } from './campus.ts';
import type { Page } from './campus.ts';

export function assignmentFields(page: Page, id: string) {
  if (page.url.origin !== MOODLE || page.url.pathname !== '/mod/assign/view.php' || page.url.searchParams.get('id') !== id) {
    throw new CampusError('Moodle mengalihkan pembacaan dari tugas yang dipilih.');
  }
  const $ = load(page.body);
  const table = $('#region-main .submissionsummarytable table').filter((_, el) => !$(el).parentsUntil('.submissionsummarytable', 'table').length);
  if (table.length !== 1) throw new CampusError('Tabel pengumpulan individu tidak ditemukan.');
  const fields = new Map<string, string>();
  const rows = table.find('tr').filter((_, row) => $(row).closest('table').is(table));
  rows.each((_, el) => {
    const cells = $(el).children('th,td');
    const name = compact(cells.eq(0).text()).toLowerCase();
    if (cells.length === 2 && !fields.has(name)) fields.set(name, compact(cells.eq(1).text()));
  });
  const status = fields.get('submission status') ?? fields.get('status pengumpulan');
  const due = fields.get('due date') ?? fields.get('batas waktu') ?? fields.get('tanggal jatuh tempo');
  if (!status || due === '') throw new CampusError('Status atau tenggat pada detail Moodle tidak terbaca.');
  return {
    status,
    due: due ?? null,
    grading: fields.get('grading status') ?? fields.get('status penilaian') ?? null,
    title: compact($('#region-main h2').first().text()),
    courseId: $('body').attr('class')?.match(/(?:^|\s)course-(\d+)(?=\s|$)/)?.[1],
  };
}
