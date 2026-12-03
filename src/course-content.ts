import { createHash } from 'node:crypto';
import { load, type CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import { CampusAuthRequired, CampusError, compact, MOODLE, openSpada, type CampusSession, type Page } from './campus.ts';

export type TaskHint = { text: string; location?: string };
export type MaterialKind = 'assign' | 'resource' | 'folder' | 'url' | 'page' | 'book' | 'label' | 'quiz' | 'other';
export type Material = { id: string; title: string; kind: MaterialKind; href: string | null; hints: TaskHint[]; embedded: TaskLink[] };
export type CourseSection = { id: string; title: string; items: Material[]; hints: TaskHint[]; embedded: TaskLink[]; href: string | null };
type TaskLink = { title: string; href: string };
export type MaterialFile = { id: string; name: string };
export type MaterialDetail = { hints: TaskHint[]; embedded: TaskLink[]; files: MaterialFile[] };
type Asset = MaterialFile & { url: URL };

export const moodleId = /^[1-9]\d{0,19}$/;
export const assetId = /^[A-Za-z0-9_-]{43}$/;
const knownKinds = new Set(['assign', 'resource', 'folder', 'url', 'page', 'book', 'label', 'quiz']);
const modulePath = /^\/mod\/([a-z][a-z0-9_]*)\/view\.php$/;
const filePath = /^\/pluginfile\.php\/[1-9]\d*\/mod_(resource|folder|page)\/content\/.+\/([^/]+)$/;
const heading = /^(?:[\d.)\-•\s]+)?(?:tugas|penugasan|latihan(?:\s+(?:mandiri|praktik|soal))?|assignment|exercises?|hands[ -]on|praktik mandiri)\b(?!\s+(?:dan|adalah|merupakan|dari|yang|ini))(?=\s|[:.\-!?]|$)/iu;
const instruction = /\b(?:kumpulkan|unggah|kerjakan|kirimkan|submit|upload)\b.{0,90}\b(?:tugas|latihan|soal|laporan|jawaban|hasil|file|worksheet|assignment|work|answer|report)\b/iu;

export function taskHints(lines: string[], location?: string): TaskHint[] {
  const cleaned = lines.map(compact).filter(Boolean);
  const results: TaskHint[] = [];
  for (const [index, line] of cleaned.entries()) {
    if ((!heading.test(line) || line.length > 200) && !instruction.test(line.slice(0, 400))) continue;
    const next = cleaned[index + 1];
    const text = [line, next && !heading.test(next) ? next : ''].filter(Boolean).join('\n');
    const excerpt = text.length > 360 ? text.slice(0, 359) + '…' : text;
    if (!results.some(result => result.text === excerpt || result.text.split('\n').includes(line))) results.push({ text: excerpt, location });
    if (results.length === 4) break;
  }
  return results;
}

function officialUrl(value: string, base: URL) {
  const url = URL.parse(value, base);
  return url?.origin === MOODLE && !url.username && !url.password ? url : null;
}

function materialText($: CheerioAPI, scope: Element[], base: URL, includeText = false) {
  const content = $(scope).clone();
  content.find('script,style,template,[hidden],.accesshide,.sr-only').remove();
  const links = new Map<string, TaskLink>();
  for (const anchor of content.find('a[href]').toArray()) {
    const url = officialUrl($(anchor).attr('href')!, base);
    const id = url?.searchParams.get('id');
    if (url?.pathname !== '/mod/assign/view.php' || !id || !moodleId.test(id)) continue;
    const href = `${MOODLE}/mod/assign/view.php?id=${id}`;
    links.set(href, { title: compact($(anchor).text()) || 'Tugas Moodle', href });
  }
  content.find('br').replaceWith('\n');
  content.find('p,li,div,h1,h2,h3,h4,h5,h6,tr').append('\n');
  const lines = content.toArray().flatMap(node => $(node).text().split('\n'));
  const text = includeText ? lines.map(compact).filter(Boolean).join('\n') : '';
  return { hints: taskHints(lines), embedded: [...links.values()],
    ...(includeText ? { text: text.slice(0, 60_000), truncated: text.length > 60_000 } : {}) };
}

function requireMoodle(page: Page, $: CheerioAPI) {
  if (page.url.origin !== MOODLE) throw new CampusError('Halaman Moodle tidak dikenali.');
  if (page.url.pathname === '/login/index.php' || $('body#page-login-index, form#login input[name=username]').length) {
    throw new CampusAuthRequired('Sesi Moodle berakhir.');
  }
}

export function courseSections(page: Page, courseId: string): CourseSection[] {
  const $ = load(page.body);
  requireMoodle(page, $);
  const root = $('#region-main .course-content');
  const sections = root.find('.section[id^=section-]');
  if (page.url.pathname !== '/course/view.php' || page.url.searchParams.get('id') !== courseId
    || !$('body').hasClass(`course-${courseId}`) || root.length !== 1 || !sections.length) {
    throw new CampusError('Daftar topik kelas Moodle tidak dapat dibaca.');
  }

  return sections.toArray().flatMap(section => {
    const element = $(section);
    const id = element.attr('id')!;
    const nameNode = element.find('.sectionname,.section-title,[data-for="section_title"]').first().clone();
    nameNode.find('.accesshide,.sr-only,.editing').remove();
    const title = compact(nameNode.text()) || (id === 'section-0' ? 'Umum' : `Topik ${id.replace('section-', '')}`);
    const items = new Map<string, Material>();
    for (const node of element.find('[id^=module-]').toArray()) {
      const row = $(node);
      const moduleId = row.attr('id')?.slice(7);
      if (row.closest('.section[id^=section-]')[0] !== section || !moduleId || !moodleId.test(moduleId) || items.has(moduleId)) continue;
      const module = row.attr('class')?.match(/(?:^|\s)modtype_([a-z][a-z0-9_]*)(?=\s|$)/)?.[1] ?? '';
      const kind = (knownKinds.has(module) ? module : 'other') as MaterialKind;
      const instance = row.find('.activityinstance,.activityname').first();
      const link = instance.find('a[href]').first();
      const url = officialUrl(link.attr('href') ?? '', page.url);
      const actualModule = url?.pathname.match(modulePath)?.[1];
      const href = actualModule && (!module || actualModule === module) && url?.searchParams.get('id') === moduleId
        ? `${MOODLE}/mod/${actualModule}/view.php?id=${moduleId}` : null;
      const label = instance.find('.instancename').first().clone();
      label.find('.accesshide,.sr-only').remove();
      const description = row.find('.activity-description,.contentafterlink,.description-inner').toArray();
      const top = description.filter(el => !description.some(other => other !== el && $(el).parents().toArray().includes(other)));
      const text = materialText($, top, page.url);
      const labelText = kind === 'label' ? compact($(top).text()).slice(0, 100) : '';
      const name = compact(label.text()) || compact(instance.clone().find('.accesshide,.sr-only').remove().end().text()) || labelText;
      if (name || href || text.hints.length || text.embedded.length) {
        items.set(moduleId, { id: moduleId, title: name || 'Catatan dosen', kind, href, ...text });
      }
    }
    const summary = element.find('.summarytext,.section-summary').filter((_, node) => !$(node).parents('[id^=module-]').length);
    const text = materialText($, summary.toArray(), page.url);
    let href: string | null = null;
    const sectionLink = officialUrl(nameNode.find('a[href]').attr('href') ?? '', page.url);
    if (sectionLink?.pathname === '/course/section.php' && moodleId.test(sectionLink.searchParams.get('id') ?? '')) {
      href = `${MOODLE}${sectionLink.pathname}?id=${sectionLink.searchParams.get('id')}`;
    } else if (sectionLink?.pathname === '/course/view.php' && sectionLink.searchParams.get('id') === courseId
      && /^\d+$/.test(sectionLink.searchParams.get('section') ?? '')) {
      href = `${MOODLE}${sectionLink.pathname}?id=${courseId}&section=${sectionLink.searchParams.get('section')}`;
    }
    return items.size || href || text.hints.length || text.embedded.length ? [{ id, title, items: [...items.values()], href, ...text }] : [];
  });
}

export function materialAsset(value: string, base: URL, kind: 'resource' | 'folder' | 'page'): Asset | null {
  const url = officialUrl(value, base);
  const match = url?.pathname.match(filePath);
  if (!url || match?.[1] !== kind) return null;
  let name: string;
  try { name = decodeURIComponent(match[2]); } catch { return null; }
  if (!name || /[\\/\x00-\x1f\x7f]/.test(name) || name === '.' || name === '..') return null;
  url.hash = '';
  url.search = '?forcedownload=1';
  return { id: createHash('sha256').update(url.href).digest('base64url'), name, url };
}

export function materialDetail(page: Page, courseId: string, entry: { id: string; kind: 'folder' | 'page' }, includeText = false) {
  const $ = load(page.body);
  requireMoodle(page, $);
  if (page.url.pathname !== `/mod/${entry.kind}/view.php` || page.url.searchParams.get('id') !== entry.id
    || !$('body').hasClass(`course-${courseId}`)) return null;
  const root = $('#region-main');
  const scope = entry.kind === 'page' ? root.find('.generalbox,.page-content,#intro') : root.find('#intro,.foldertree');
  if (root.length !== 1) return null;
  const details = scope.toArray();
  const textScope = details.filter(node => !details.some(other => other !== node && $(node).parents().toArray().includes(other)));
  const files = new Map<string, Asset>();
  scope.find('a[href],object[data],iframe[src],embed[src]').each((_, element) => {
    const value = $(element).attr('href') ?? $(element).attr('data') ?? $(element).attr('src') ?? '';
    const asset = materialAsset(value, page.url, entry.kind);
    if (asset) files.set(asset.id, asset);
  });
  return { ...materialText($, includeText ? textScope : details, page.url, includeText), files: [...files.values()] };
}

export async function openCourse(session: CampusSession, credentials: { nim: string; password: string }, courseId: string) {
  await openSpada(session, credentials.nim, credentials.password);
  return session.read(`${MOODLE}/course/view.php?id=${courseId}`);
}
