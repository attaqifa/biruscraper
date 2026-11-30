import { load } from 'cheerio';
import { CampusSession, SIAKAD, compact, uniqueLink, type Page } from './campus.ts';

export type Meeting = {
  weekday: number;
  starts_at: string;
  ends_at: string;
  code: string;
  title: string;
  lecturer: string | null;
  room: string | null;
  link: string | null;
};

export type WeeklySchedule = { term: string; class_name: string; meetings: Meeting[] };

const schedulePath = '/mahasiswa/jadwal/index/gm/akademik';
const ajaxPath = schedulePath + '/first_load/yes';
const weekdays = ['senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu', 'minggu'];
const timeRange = /^([01]\d|2[0-3]):([0-5]\d)\s*[-–]\s*([01]\d|2[0-3]):([0-5]\d)$/;

export function parseSchedule(page: Page): WeeklySchedule | null {
  if (page.url.origin !== SIAKAD || page.url.pathname !== ajaxPath) return null;
  const $ = load(page.body);
  const headings = $('h3').toArray().map(element => compact($(element).text()));
  const terms = headings.map(heading => heading.match(/^Tahun Akademik\s*:\s*(20\d{2}\/20\d{2} (?:Ganjil|Genap))$/i)?.[1]).filter(Boolean);
  const classes = headings.map(heading => heading.match(/^Kelas\s*:\s*([^:]{1,40})$/i)?.[1]).filter(Boolean);
  const table = $('table#mytable');
  if (terms.length !== 1 || classes.length !== 1 || table.length !== 1 || $('#form_login').length) return null;

  const headers = table.find('thead th').toArray().map(cell => compact($(cell).text()).toUpperCase());
  const dayIndex = headers.indexOf('HARI');
  const timeIndex = headers.indexOf('JAM');
  const codeIndex = headers.indexOf('KODE MK');
  const titleIndex = headers.indexOf('MATA KULIAH');
  const lecturerIndex = headers.indexOf('DOSEN');
  const roomIndex = headers.findIndex(header => /^(RUANG|RUANGAN|RUANG KULIAH)$/.test(header));
  const linkIndex = headers.indexOf('LINK URL');
  if ([dayIndex, timeIndex, codeIndex, titleIndex].some(index => index < 0)) return null;

  const rows = table.find('tbody > tr').toArray();
  if (!rows.length) return null;
  if (rows.length === 1 && $(rows[0]).children().length === 1
    && /^Tidak ada (?:data|jadwal)[.!]?$/i.test(compact($(rows[0]).text()))) {
    return { term: terms[0]!, class_name: classes[0]!, meetings: [] };
  }

  const meetings = new Map<string, Meeting>();
  for (const row of rows) {
    const cells = $(row).children('td');
    if (cells.length !== headers.length) return null;
    const read = (index: number) => index >= 0 ? compact(cells.eq(index).text()) : '';
    const weekday = weekdays.indexOf(read(dayIndex).toLowerCase().replace(/['’]/g, '')) + 1;
    const time = read(timeIndex).match(timeRange);
    const code = read(codeIndex);
    const title = read(titleIndex);
    if (!weekday || !time || !code || !title) return null;
    const [, startHour, startMinute, endHour, endMinute] = time;
    const starts_at = startHour + ':' + startMinute;
    const ends_at = endHour + ':' + endMinute;
    if (ends_at <= starts_at) return null;

    const href = linkIndex >= 0 ? cells.eq(linkIndex).find('a[href]').attr('href') : undefined;
    const url = href && URL.parse(href);
    const link = url && url.href !== SIAKAD + '/' && url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
    const room = read(roomIndex);
    const meeting = { weekday, starts_at, ends_at, code, title, lecturer: read(lecturerIndex) || null,
      room: room && room !== '-' ? room : null, link };
    meetings.set(JSON.stringify(meeting), meeting);
  }
  return { term: terms[0]!, class_name: classes[0]!, meetings: [...meetings.values()].sort((a, b) =>
    a.weekday - b.weekday || a.starts_at.localeCompare(b.starts_at) || a.ends_at.localeCompare(b.ends_at) || a.code.localeCompare(b.code)) };
}

export async function readSchedule(session: CampusSession, home: Page): Promise<WeeklySchedule | null> {
  try {
    const menu = uniqueLink(home, 'a.ajaxify[href]', (label, url) =>
      label === 'Jadwal Perkuliahan' && url.origin === SIAKAD && url.pathname === schedulePath);
    menu.pathname = ajaxPath;
    return parseSchedule(await session.read(menu.href, undefined, true, AbortSignal.timeout(6_000)));
  } catch {
    return null;
  }
}
