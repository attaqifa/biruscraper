import { load } from 'cheerio';
import { MOODLE, type Page } from './campus.ts';

const months = ['january januari', 'february februari', 'march maret', 'april', 'may mei', 'june juni',
  'july juli', 'august agustus', 'september', 'october oktober', 'november', 'december desember'];

// A candidate is used only to find the matching event. Its calendar timestamp is authoritative.
export function candidateTime(raw: string) {
  const parts = /^(?:[\p{L}]+,\s*)?(\d{1,2})\s+([\p{L}]+)\s+(\d{4}),?\s+(\d{1,2})[:.](\d{2})(?:\s*(AM|PM))?$/iu.exec(raw.trim());
  if (!parts) return null;
  const [, day, name, year, hour, minute, period] = parts;
  const month = months.findIndex(names => names.split(' ').includes(name.toLowerCase()));
  if (month < 0 || +minute > 59 || (period ? +hour < 1 || +hour > 12 : +hour > 23)) return null;
  const hours = period ? +hour % 12 + (period.toUpperCase() === 'PM' ? 12 : 0) : +hour;
  const wall = new Date(Date.UTC(+year, month, +day, hours, +minute));
  if (wall.getUTCDate() !== +day || wall.getUTCMonth() !== month) return null;
  return { day: wall.toISOString().slice(0, 10), seconds: wall.getTime() / 1000 - 7 * 3600 };
}

export function calendarReader(read: (url: string) => Promise<Page>) {
  const days = new Map<string, Map<string, Set<number>>>();
  return async (id: string, raw: string | null, activity: 'assign' | 'quiz' = 'assign') => {
    const candidate = raw && candidateTime(raw);
    if (!candidate) return null;
    let events = days.get(candidate.day);
    if (!events) {
      events = new Map();
      const noon = Date.parse(candidate.day + 'T12:00:00+07:00') / 1000;
      const page = await read(MOODLE + '/calendar/view.php?view=day&time=' + noon);
      if (page.url.origin !== MOODLE || page.url.pathname !== '/calendar/view.php') return null;
      const $ = load(page.body);
      for (const event of $('[data-event-id]').toArray()) {
        const links = $(event).find('a[href]').toArray().map(el => URL.parse($(el).attr('href')!, page.url))
          .filter(url => url?.origin === MOODLE);
        const ids = new Set(links.flatMap(url => {
          const kind = url?.pathname.match(/^\/mod\/(assign|quiz)\/view\.php$/)?.[1];
          const id = url?.searchParams.get('id');
          return kind && id ? [kind + ':' + id] : [];
        }));
        if (ids.size !== 1) continue;
        const [task] = ids;
        if (!task) continue;
        const times = events.get(task) ?? new Set<number>();
        for (const url of links) {
          if (url?.pathname === '/calendar/view.php' && url.searchParams.get('view') === 'day') times.add(Number(url.searchParams.get('time')));
        }
        events.set(task, times);
      }
      days.set(candidate.day, events);
    }
    return events.get(activity + ':' + id)?.has(candidate.seconds) ? new Date(candidate.seconds * 1000).toISOString() : null;
  };
}
