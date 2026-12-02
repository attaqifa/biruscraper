import { createHash } from 'node:crypto';
import { load } from 'cheerio';
import { CampusAuthRequired, CampusError, compact, MOODLE, openSpada } from './campus.ts';
import type { CampusSession } from './campus.ts';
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

export function assignmentContent(page: Page, id: string, courseId: string) {
  const $ = load(page.body);
  if (page.url.pathname === '/login/index.php' || $('body#page-login-index, form#login input[name=username]').length) {
    throw new CampusAuthRequired('Sesi Moodle berakhir.');
  }
  if (page.url.origin !== MOODLE || page.url.pathname !== '/mod/assign/view.php' || page.url.searchParams.get('id') !== id
    || !$('body#page-mod-assign-view').hasClass(`course-${courseId}`) || $('#region-main').length !== 1) return null;

  const context = $('body').attr('class')?.match(/(?:^|\s)context-([1-9]\d*)(?=\s|$)/)?.[1];
  const intro = $('#region-main #intro, #region-main .activity-description').first();
  const attachments = new Map<string, { id: string; name: string; url: URL }>();
  for (const anchor of intro.find('a[href]').toArray()) {
    const url = URL.parse($(anchor).attr('href')!, page.url);
    const path = url?.pathname.match(/^\/pluginfile\.php\/([1-9]\d*)\/mod_assign\/(?:intro|introattachment|activityattachment)\/.+\/([^/]+)$/);
    if (!url || !path || url.origin !== MOODLE || url.username || url.password || (context && path[1] !== context)) continue;
    let name: string;
    try { name = decodeURIComponent(path[2]); } catch { continue; }
    if (!name || /[\\/\x00-\x1f\x7f]/.test(name) || name === '.' || name === '..') continue;
    url.hash = '';
    url.search = '?forcedownload=1';
    const key = createHash('sha256').update(url.href).digest('base64url');
    attachments.set(key, { id: key, name, url });
    if (!url.pathname.includes('/mod_assign/intro/')) $(anchor).remove();
  }
  intro.find('script,style,template,[hidden]').remove();
  intro.find('br').replaceWith('\n');
  intro.find('p,li,div,h2,h3,h4,h5,tr').append('\n');
  const instructions = intro.text().split('\n').map(compact).filter(Boolean).join('\n');
  return { instructions, attachments: [...attachments.values()] };
}

export async function openAssignmentContent(session: CampusSession, credentials: { nim: string; password: string },
  id: string, courseId: string) {
  await openSpada(session, credentials.nim, credentials.password);
  // Enter the course through Moodle before opening an activity in a fresh SSO session.
  await session.read(`${MOODLE}/course/view.php?id=${courseId}`);
  return assignmentContent(await session.read(`${MOODLE}/mod/assign/view.php?id=${id}`), id, courseId);
}
