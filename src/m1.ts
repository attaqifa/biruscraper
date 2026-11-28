import { CampusError, CampusSession, campusErrorMessage, compact, MOODLE, SPADA, openSpada, uniqueLink } from './campus.ts';
import type { Page } from './campus.ts';
import { assignmentFields } from './assignments.ts';

export function settings(env: NodeJS.ProcessEnv) {
  const keys = ['M1_NIM', 'M1_PASSWORD', 'M1_COURSE', 'M1_ASSIGNMENT_ID', 'M1_EXPECTED_STATUS', 'M1_EXPECTED_DUE'] as const;
  const missing = keys.filter(key => !env[key]?.trim());
  if (missing.length) throw new CampusError('Lengkapi ' + missing.join(', ') + '.');
  if (!/^\d+$/.test(env.M1_ASSIGNMENT_ID!)) throw new CampusError('ID aktivitas harus berupa angka.');
  return { nim: env.M1_NIM!.trim(), password: env.M1_PASSWORD!, course: compact(env.M1_COURSE!),
    id: env.M1_ASSIGNMENT_ID!, status: compact(env.M1_EXPECTED_STATUS!), due: compact(env.M1_EXPECTED_DUE!) };
}

export function readAssignment(page: Page, id: string) {
  const { status, due } = assignmentFields(page, id);
  return { status, due };
}

export async function runOnce(config: ReturnType<typeof settings>, transport: typeof fetch = fetch, signal?: AbortSignal) {
  // A new cookie jar on every invocation, including the second verification run.
  const session = new CampusSession(transport, signal);
  const start = performance.now();
  let stage = 'login SIAKAD';
  try {
    const spada = await openSpada(session, config.nim, config.password, current => { stage = current; });
    stage = 'kelas Spada';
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
    return { ok: false, stage, reason: campusErrorMessage(error), durationMs: Math.round(performance.now() - start) };
  }
}
