import { load } from 'cheerio';
import { CampusError, compact, MOODLE, type Page } from './campus.ts';

export type Quiz = {
  id: string; title: string; availability: 'upcoming' | 'open' | 'closed' | 'unknown';
  attempt: 'submitted' | 'in_progress' | 'not_submitted' | 'unknown';
  opens_text: string | null; closes_text: string | null;
  opens_at: string | null; closes_at: string | null; checked_at: string;
};

export function quizFields(page: Page, id: string, courseId: string): Quiz {
  const $ = load(page.body);
  const main = $('#region-main');
  const title = compact($('#page-header h1').first().text() || main.find('h2').first().text());
  if (page.url.origin !== MOODLE || page.url.pathname !== '/mod/quiz/view.php' || page.url.searchParams.get('id') !== id
    || !$('body#page-mod-quiz-view').hasClass(`course-${courseId}`) || main.length !== 1 || !title) {
    throw new CampusError('Halaman informasi kuis Moodle tidak dapat dikonfirmasi.');
  }

  const info = main.find('.quizinfo').toArray().flatMap(el => {
    const lines = $(el).find('p,li').toArray();
    return (lines.length ? lines : [el]).map(line => compact($(line).text()));
  });
  const findDate = (pattern: RegExp) => info.map(line => line.match(pattern)?.[1]).find(Boolean)?.replace(/\.$/, '') ?? null;
  const opensLater = findDate(/^This quiz will open(?: on)? (.+)$/i);
  const closed = findDate(/^This quiz closed on (.+)$/i);
  const opens_text = opensLater ?? findDate(/^This quiz opened on (.+)$/i);
  const closes_text = closed ?? findDate(/^(?:This quiz will close on|The quiz is available until:) (.+)$/i);
  const canAttempt = main.find('form[action]').toArray().some(el => {
    const url = URL.parse($(el).attr('action')!, page.url);
    return url?.origin === MOODLE && url.pathname === '/mod/quiz/startattempt.php';
  });
  const availability = closed || info.includes('This quiz is closed') ? 'closed' : opensLater ? 'upcoming'
    : canAttempt || info.includes('This quiz is open.') ? 'open' : 'unknown';

  const table = main.find('table.quizattemptsummary');
  const stateIndex = table.find('tr').first().children('th').toArray()
    .findIndex(cell => /^(state|status)$/i.test(compact($(cell).text())));
  const states = stateIndex < 0 || table.length !== 1 ? [] : table.find('tbody tr').toArray().map(row => {
    const cell = $(row).children('td,th').eq(stateIndex);
    const label = compact(cell.contents().filter((_, node) => node.type === 'text').text());
    return (label || compact(cell.text())).toLowerCase();
  });
  const attempt = states.some(state => /^(in progress|overdue)\b/.test(state)) ? 'in_progress'
    : states.some(state => /^finished\b/.test(state)) ? 'submitted'
      : (states.length && states.every(state => /^never submitted\b/.test(state))) || (!table.length && canAttempt)
        ? 'not_submitted' : 'unknown';
  return { id, title, availability, attempt, opens_text, closes_text, opens_at: null, closes_at: null,
    checked_at: new Date().toISOString() };
}
