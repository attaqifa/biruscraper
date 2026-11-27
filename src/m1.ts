import { load } from 'cheerio';
import { CampusError, CampusSession, campusUrl, compact, MOODLE, SIAKAD, SPADA, signIn } from './campus.ts';
import type { Page } from './campus.ts';

export function settings(env: NodeJS.ProcessEnv) {
  const keys = ['M1_NIM', 'M1_PASSWORD', 'M1_COURSE', 'M1_ASSIGNMENT_ID', 'M1_EXPECTED_STATUS', 'M1_EXPECTED_DUE'] as const;
  const missing = keys.filter(key => !env[key]?.trim());
  if (missing.length) throw new CampusError('Lengkapi ' + missing.join(', ') + '.');
  if (!/^\d+$/.test(env.M1_ASSIGNMENT_ID!)) throw new CampusError('ID aktivitas harus berupa angka.');
  return { nim: env.M1_NIM!.trim(), password: env.M1_PASSWORD!, course: compact(env.M1_COURSE!),
    id: env.M1_ASSIGNMENT_ID!, status: compact(env.M1_EXPECTED_STATUS!), due: compact(env.M1_EXPECTED_DUE!) };
}

function uniqueLink(page: Page, selector: string, accept: (label: string, href: URL) => boolean, parent = false) {
  const $ = load(page.body);
  const found = new Set<string>();
  for (const el of $(selector).toArray()) {
    const anchor = $(el);
    const raw = anchor.attr('href');
    if (!raw) continue;
    const href = new URL(raw, page.url);
    if (accept(compact((parent ? anchor.parent() : anchor).text()), href)) found.add(href.href);
  }
  if (found.size !== 1) throw new CampusError('Tautan yang sesuai tidak ditemukan secara unik.');
  return campusUrl([...found][0], page.url.href);
}

export function readAssignment(page: Page, id: string) {
  if (page.url.origin !== MOODLE || page.url.pathname !== '/mod/assign/view.php' || page.url.searchParams.get('id') !== id) {
    throw new CampusError('Moodle mengalihkan pembacaan dari tugas yang dipilih.');
  }
  const $ = load(page.body);
  const table = $('#region-main .submissionsummarytable table');
  if (table.length !== 1) throw new CampusError('Tabel pengumpulan individu tidak ditemukan.');
  const fields = new Map<string, string>();
  table.find('tr').each((_, el) => {
    const cells = $(el).children('th,td');
    if (cells.length === 2) fields.set(compact(cells.eq(0).text()).toLowerCase(), compact(cells.eq(1).text()));
  });
  const status = fields.get('submission status') ?? fields.get('status pengumpulan');
  const due = fields.get('due date') ?? fields.get('batas waktu');
  if (!status || due === '') throw new CampusError('Status atau tenggat pada detail Moodle tidak terbaca.');
  return { status, due: due ?? null };
}

export async function runOnce(config: ReturnType<typeof settings>, transport: typeof fetch = fetch, signal?: AbortSignal) {
  // A new cookie jar on every invocation, including the second verification run.
  const session = new CampusSession(transport, signal);
  const start = performance.now();
  let stage = 'login SIAKAD';
  try {
    const home = await signIn(session, config.nim, config.password);
    stage = 'identitas SIAKAD';
    const $ = load(home.body);
    const identity = compact($('.username-hide-on-mobile').first().text());
    if (!identity.split(/[^\p{L}\p{N}]+/u).includes(config.nim)) throw new CampusError('Identitas pada menu akun tidak cocok.');

    stage = 'menu LMS';
    const menu = uniqueLink(home, 'a.ajaxify[href]', (label, url) => label === 'LMS' && url.origin === SIAKAD);
    // This suffix and AJAX request are how SIAKAD's official sidebar loads the menu.
    menu.pathname = menu.pathname.replace(/\/$/, '') + '/first_load/yes';
    const connector = await session.read(menu.href, undefined, true);
    stage = 'konektor Spada';
    const entry = uniqueLink(connector, 'a[href]', (label, url) =>
      /connect to lms polinema/i.test(label) && url.hostname === new URL(SPADA).hostname);
    let spada = await session.read(entry.href);
    if (spada.url.origin !== SPADA) throw new CampusError('Konektor tidak membuka Spada.');
    const landing = load(spada.body);
    if (landing('script:not([src])').toArray().some(el => landing(el).text().trim() === 'window.location=String(window.location);')) {
      spada = await session.read(spada.url.href);
    }

    stage = 'kelas Spada';
    if (spada.url.origin !== SPADA) throw new CampusError('Daftar kelas tidak terbuka di Spada.');
    const course = uniqueLink(spada, '#galleryGrid a[href]', (label, url) =>
      label === config.course && (url.origin === MOODLE || (url.origin === SPADA && url.searchParams.has('gotourl'))), true);
    const moodle = await session.read(course.href);
    stage = 'kelas Moodle';
    if (moodle.url.origin !== MOODLE || moodle.url.pathname !== '/course/view.php') throw new CampusError('Kelas tidak terbuka di Moodle.');
    const assignment = uniqueLink(moodle, '#region-main a[href]', (_, url) =>
      url.origin === MOODLE && url.pathname === '/mod/assign/view.php' && url.searchParams.get('id') === config.id);

    stage = 'detail Moodle';
    const detail = readAssignment(await session.read(assignment.href), config.id);
    stage = 'pembandingan';
    if (detail.status !== config.status) throw new CampusError('Status berbeda dari pembanding Moodle.');
    if (detail.due !== (config.due === 'NONE' ? null : config.due)) throw new CampusError('Tenggat berbeda dari pembanding Moodle.');
    return { ok: true, stage, identityMatches: true, statusMatches: true, dueMatches: true, durationMs: Math.round(performance.now() - start) };
  } catch (error) {
    // Do not expose URLs from fetch/URL parsing, SSO parameters, or upstream messages.
    let reason = 'Respons kampus belum dapat dibaca.';
    if (error instanceof TypeError) {
      const code = (error.cause as NodeJS.ErrnoException | undefined)?.code;
      reason = typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? 'Koneksi gagal (' + code + ').' : 'Koneksi atau alamat navigasi tidak valid.';
    } else if (error instanceof Error && error.name === 'TimeoutError') {
      reason = 'Batas waktu koneksi terlampaui.';
    } else if (error instanceof CampusError) {
      reason = error.message;
    }
    return { ok: false, stage, reason, durationMs: Math.round(performance.now() - start) };
  }
}
