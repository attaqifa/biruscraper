import { load } from 'cheerio';
import { ATTENDANCE_DATA_PATH, SIAKAD, compact, uniqueLink, type CampusSession, type Page } from './campus.ts';
import type { Grades } from './grade-stats.ts';
import { readGrades } from './grades.ts';

export const attendancePath = '/mahasiswa/presensi/index/gm/akademik';
export const krsPath = '/mahasiswa/krs/index/gm/akademik';
const ajax = '/first_load/yes';
const absenceKinds = ['unexcused', 'excused', 'sick'] as const;
type Absences = Record<typeof absenceKinds[number], number>;
export type CourseAttendance = { title: string } & Absences;
// `previous` is the regular semester before `term`: its alpa decides this semester's compensation (kompen).
export type TermAttendance = { term: string; courses: CourseAttendance[] };
export type Attendance = TermAttendance & { previous?: TermAttendance | null };
export type Krs = { term: string | null; print_starts_on: string; print_ends_on: string };
export type AcademicRead = { attendance: Attendance | null; krs: Krs | null; grades: Grades | null };

const settled = <T>(result: PromiseSettledResult<T>) => result.status === 'fulfilled' ? result.value : null;
const blank = (): Absences => ({ unexcused: 0, excused: 0, sick: 0 });

function duration(text: string) {
  const match = /^(\d{1,5}):(\d{1,2})$/.exec(text);
  return match && Number(match[2]) < 60 ? Number(match[1]) * 60 + Number(match[2]) : null;
}

export function parseAttendance(page: Page, term: string): TermAttendance | null {
  if (page.url.href !== SIAKAD + ATTENDANCE_DATA_PATH) return null;
  const $ = load(page.body);
  const table = $('table');
  const headers = table.find('thead th').toArray().map(el => compact($(el).text()).toUpperCase());
  if (table.length !== 1 || headers.join('|') !== 'NO|MATA KULIAH|PERTEMUAN|TANGGAL|ALPHA|IJIN|SAKIT'
    || $('#form_login').length) return null;

  const rows = table.find('tbody > tr').toArray();
  if (!rows.length) return null;
  if (rows.length === 1 && $(rows[0]).children('td[colspan="7"]').length === 1
    && /^Tidak ada data(?: presensi| absensi)?[.!]?$/i.test(compact($(rows[0]).text()))) return { term, courses: [] };

  const courses = new Map<string, CourseAttendance>();
  const sum = blank();
  let subtotal = false;
  let total = false;
  for (const row of rows) {
    const cells = $(row).children('td,th').toArray();
    const texts = cells.map(cell => compact($(cell).text()));
    const first = cells[0] && $(cells[0]);
    if (total) return null;
    if (texts[0] === 'Total AIS' && first && first.attr('colspan') === '4' && cells.length === 2) {
      total = subtotal && duration(texts[1]) === absenceKinds.reduce((value, kind) => value + sum[kind], 0);
      if (!total) return null;
      continue;
    }
    if (texts[0] === 'Jumlah' && first && first.attr('colspan') === '4' && cells.length === 4) {
      if (subtotal || !absenceKinds.every((kind, index) => duration(texts[index + 1]) === sum[kind])) return null;
      subtotal = true;
      continue;
    }
    const title = texts[1];
    if (subtotal || cells.length !== headers.length || !/^\d+$/.test(texts[0]) || !title) return null;
    const course = courses.get(title) ?? { title, ...blank() };
    for (const [index, kind] of absenceKinds.entries()) {
      const minutes = duration(texts[4 + index]);
      if (minutes === null) return null;
      course[kind] += minutes;
      sum[kind] += minutes;
    }
    courses.set(title, course);
  }
  return total ? { term, courses: [...courses.values()].sort((a, b) => a.title.localeCompare(b.title, 'id')) } : null;
}

function printDate(value: string) {
  const [day, month, year] = value.split('-');
  const iso = `${year}-${month}-${day}`;
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

export function parseKrs(page: Page, term: string | null): Krs | null {
  if (page.url.href !== SIAKAD + krsPath + ajax) return null;
  const $ = load(page.body);
  if ($('#form_login').length) return null;
  $('script,style').remove();
  const text = compact($('body').text());
  const range = /Cetak KRS dapat dilakukan mulai tanggal (\d{2}-\d{2}-20\d{2}) sampai dengan tanggal (\d{2}-\d{2}-20\d{2})/i.exec(text);
  if (!range) return null;
  const print_starts_on = printDate(range[1]);
  const print_ends_on = printDate(range[2]);
  return print_starts_on && print_ends_on && print_starts_on <= print_ends_on ? { term, print_starts_on, print_ends_on } : null;
}

export async function readAcademics(session: CampusSession, home: Page, term: string | null): Promise<AcademicRead> {
  async function menu(label: string, path: string, signal: AbortSignal) {
    const url = uniqueLink(home, 'a.ajaxify[href]', (text, url) => text === label && url.href === SIAKAD + path);
    return session.read(url.href + ajax, undefined, true, signal);
  }
  async function attendance() {
    if (!term) return null;
    const signal = AbortSignal.timeout(12_000);
    const page = await menu('Presensi', attendancePath, signal);
    if (page.url.href !== SIAKAD + attendancePath + ajax) return null;
    const $ = load(page.body);
    const options = $('select#idThnSem option[value]').toArray().map(el => ({ value: $(el).attr('value') ?? '', label: compact($(el).text()) }))
      .filter(option => /^20\d{2}[12]$/.test(option.value) && option.label);
    const active = options.filter(option => option.label === term);
    if (active.length !== 1) return null;
    const current = parseAttendance(await session.readAttendance(active[0].value, signal), term);
    if (!current) return null;
    // Semester codes sort by year then 1 (ganjil) / 2 (genap), so the previous regular term is the largest code below.
    const earlier = options.filter(option => option.value < active[0].value).sort((a, b) => b.value.localeCompare(a.value))[0];
    if (!earlier) return { ...current, previous: null };
    // An unreadable previous term fails the whole read so a stored compensation list is never replaced by nothing.
    const previous = parseAttendance(await session.readAttendance(earlier.value, signal), earlier.label);
    return previous ? { ...current, previous } : null;
  }
  async function krs() {
    return parseKrs(await menu('Kartu Rencana Studi (KRS)', krsPath, AbortSignal.timeout(6_000)), term);
  }
  // Each source is read on its own: one failure leaves the others (and that source's last snapshot) intact.
  const [attendanceResult, krsResult, gradesResult] = await Promise.allSettled([attendance(), krs(),
    readGrades(session, home, AbortSignal.timeout(15_000))]);
  return { attendance: settled(attendanceResult), krs: settled(krsResult), grades: settled(gradesResult) };
}
