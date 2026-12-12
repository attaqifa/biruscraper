import { load } from 'cheerio';
import { GRADES_DATA_PATH, SIAKAD, compact, uniqueLink, type CampusSession, type Page } from './campus.ts';
import type { GradeCourse, GradeTerm, Grades } from './grade-stats.ts';

export const gradesPath = '/mahasiswa/akademik/index/gm/akademik';
const ajax = '/first_load/yes';
const headers = 'NO|KODE MK|NAMA MATA KULIAH|SKS|JAM|NILAI';
const maxTerms = 16;

// "Nilai Mahasiswa" lists no IPS or IPK: statistics are computed from credits and letters.
// A term whose grades are not yet published returns the same table with an empty body.
export function parseGradeTerm(page: Page, term: string): GradeTerm | null {
  if (page.url.href !== SIAKAD + GRADES_DATA_PATH) return null;
  const $ = load(page.body);
  const table = $('table');
  if (table.length !== 1 || $('#form_login').length
    || table.find('thead th').toArray().map(el => compact($(el).text()).toUpperCase()).join('|') !== headers) return null;

  const courses: GradeCourse[] = [];
  for (const row of table.find('tbody > tr').toArray()) {
    const cells = $(row).children('td,th').toArray().map(cell => compact($(cell).text()));
    if (cells.length !== 6 || !/^\d+$/.test(cells[0]) || !/^\d{1,2}$/.test(cells[3]) || !cells[2]) return null;
    const letter = cells[5] && cells[5] !== '-' ? cells[5].toUpperCase() : null;
    courses.push({ code: cells[1] || null, title: cells[2], credits: Number(cells[3]), letter, points: null });
  }
  return { term, courses, official_ips: null };
}

// Reads every term listed in the semester picker. One unreadable term fails the whole read, so the IPK
// never silently leaves a semester out; the previous snapshot is kept instead.
export async function readGrades(session: CampusSession, home: Page, signal: AbortSignal): Promise<Grades | null> {
  const url = uniqueLink(home, 'a.ajaxify[href]', (text, url) => text === 'Nilai Mahasiswa' && url.href === SIAKAD + gradesPath);
  const page = await session.read(url.href + ajax, undefined, true, signal);
  if (page.url.href !== SIAKAD + gradesPath + ajax) return null;
  const $ = load(page.body);
  if ($('#form_login').length) return null;
  const options = new Map<string, string>();
  for (const el of $('select#idThnSem option[value]').toArray()) {
    const value = $(el).attr('value') ?? '';
    const label = compact($(el).text());
    if (/^20\d{2}[123]$/.test(value) && label) options.set(value, label);
  }
  if (!options.size || options.size > maxTerms) return null;

  const terms: GradeTerm[] = [];
  for (const [value, label] of [...options].sort(([a], [b]) => a.localeCompare(b))) {
    const term = parseGradeTerm(await session.readGrades(value, signal), label);
    if (!term) return null;
    terms.push(term);
  }
  return { terms, official_ipk: null };
}
