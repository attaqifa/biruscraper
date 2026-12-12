import { load } from 'cheerio';
import { assignmentFields } from './assignments.ts';
import { calendarReader } from './deadlines.ts';
import { CampusAuthRequired, CampusError, CampusSession, campusErrorMessage, campusUrl, compact, MOODLE, openSpada, SPADA } from './campus.ts';
import type { Page } from './campus.ts';
import { readSchedule, type WeeklySchedule } from './schedule.ts';
import { quizFields, type Quiz } from './quizzes.ts';
import { readAcademics, type AcademicRead } from './academics.ts';

type CourseLink = { name: string } & (
  { state: 'linked'; url: URL } | { state: 'unlinked' } | { state: 'failed'; reason: string }
);
type Assignment = { id: string; url: string; title: string; submission: Submission; statusText: string;
  gradingText: string | null; dueText: string | null; dueAt?: string | null; checkedAt: string };
type Submission = 'submitted' | 'not_submitted' | 'draft' | 'unknown';
export type CourseResult = { name: string; durationMs: number } & (
  { state: 'unlinked' } | { state: 'failed'; reason: string } |
  { state: 'complete' | 'partial'; courseId: string; linkCount: number; activityIds: string[];
    assignments: Assignment[]; failures: { id: string; reason: string }[];
    quizzes?: { complete: boolean; items: Quiz[] } }
);
type ScanResult = { durationMs: number } & (
  { state: 'failed'; stage: string; reason: string; reauthenticationRequired?: true } | { state: 'complete' | 'partial';
    linkedAtMs: number; courses: CourseResult[] }
);

const elapsed = (start: number) => Math.round(performance.now() - start);
const isId = (value: string | null): value is string => value !== null && /^[1-9]\d*$/.test(value);

class CampusSessionExpired extends CampusError {}

function checkMoodleLogin(page: Page) {
  if (page.url.origin !== MOODLE) return;
  if (page.url.pathname === '/login/index.php' || load(page.body)('body#page-login-index, form#login input[name=username]').length) {
    throw new CampusSessionExpired('Sesi Moodle berakhir saat membaca agenda.');
  }
}

function discoverCourses(page: Page): CourseLink[] {
  const $ = load(page.body);
  const gallery = $('#galleryGrid');
  const cards = gallery.children().toArray();
  if (gallery.length !== 1 || !cards.length) throw new CampusError('Galeri kelas aktif Spada belum dapat dikonfirmasi.');
  return cards.map((card, index): CourseLink => {
    const item = $(card).find('.gallery_grid_item');
    const title = compact(item.find('.gallery_image_title').text());
    const name = title || `Kelas ${index + 1}`;
    if (item.length !== 1 || !title) return { name, state: 'failed', reason: 'Kartu kelas tidak dikenali.' };
    const links = item.children('a[href]');
    if (!links.length && item.children('img.bw').length === 1) return { name, state: 'unlinked' };
    if (links.length !== 1) return { name, state: 'failed', reason: 'Tautan LMS tidak ditemukan secara unik.' };
    try {
      const url = campusUrl(links.attr('href')!, page.url.href);
      if ((url.origin === MOODLE && url.pathname === '/course/view.php' && isId(url.searchParams.get('id')) && !url.searchParams.has('section'))
        || (url.origin === SPADA && url.searchParams.has('gotourl'))) return { name, state: 'linked', url };
    } catch {
      // Never include the raw href or its SSO parameters in the result.
    }
    return { name, state: 'failed', reason: 'Alamat kelas LMS tidak dikenali.' };
  });
}

function courseIndex(page: Page, expectedId: string | null) {
  const $ = load(page.body);
  const courseId = page.url.searchParams.get('id');
  const content = $('#region-main .course-content');
  if (page.url.origin !== MOODLE || page.url.pathname !== '/course/view.php' || !isId(courseId)
    || (expectedId !== null && courseId !== expectedId) || page.url.searchParams.has('section')
    || !$('body#page-course-view-topics').hasClass(`course-${courseId}`)
    || content.length !== 1 || !content.find('.section[id^=section-]').length) {
    throw new CampusError('Daftar aktivitas lengkap kelas Moodle tidak dapat dikonfirmasi.');
  }
  const ids = new Set<string>();
  const quizIds = new Set<string>();
  let linkCount = 0;
  for (const link of content.find('a[href]').toArray()) {
    const url = URL.parse($(link).attr('href')!, page.url);
    if (url?.origin !== MOODLE) continue;
    if (url.pathname === '/course/section.php' || (url.pathname === '/course/view.php'
      && url.searchParams.get('id') === courseId && url.searchParams.has('section'))) {
      throw new CampusError('Kelas memuat bagian terpisah yang cakupannya belum dapat dikonfirmasi.');
    }
    if (url.pathname === '/mod/quiz/view.php') {
      const id = url.searchParams.get('id');
      if (isId(id)) quizIds.add(id);
      continue;
    }
    if (url.pathname !== '/mod/assign/view.php') continue;
    const id = url.searchParams.get('id');
    if (!isId(id)) throw new CampusError('Satu tautan tugas tidak mencantumkan ID Moodle yang valid.');
    linkCount++;
    ids.add(id);
  }
  return { courseId, linkCount, activityIds: [...ids], quizIds };
}

function submissionStatus(label: string): Submission {
  switch (label.toLowerCase()) {
    case 'submitted for grading':
    case 'dikirim untuk dinilai': return 'submitted';
    case 'no attempt':
    case 'tidak ada upaya': return 'not_submitted';
    case 'draft':
    case 'draft (not submitted)':
    case 'draf':
    case 'draf (belum dikirim)': return 'draft';
    default: return 'unknown';
  }
}

async function scanCourse(read: (url: string) => Promise<Page>, course: CourseLink, signal: AbortSignal,
  readQuizzes?: ReturnType<typeof calendarReader>): Promise<CourseResult> {
  const { name, state } = course;
  if (state === 'unlinked') return { name, state, durationMs: 0 };
  if (state === 'failed') return { name, state, durationMs: 0, reason: course.reason };
  const start = performance.now();
  try {
    signal.throwIfAborted();
    const expectedId = course.url.origin === MOODLE ? course.url.searchParams.get('id') : null;
    const { quizIds, ...index } = courseIndex(await read(course.url.href), expectedId);
    const assignments: Assignment[] = [];
    const failures: { id: string; reason: string }[] = [];
    for (const id of index.activityIds) {
      const url = `${MOODLE}/mod/assign/view.php?id=${id}`;
      try {
        signal.throwIfAborted();
        const detail = assignmentFields(await read(url), id);
        if (detail.courseId !== index.courseId || !detail.title) {
          throw new CampusError('Judul tugas atau identitas kelas pada halaman detail tidak cocok.');
        }
        assignments.push({ id, url, title: detail.title, submission: submissionStatus(detail.status),
          statusText: detail.status, gradingText: detail.grading, dueText: detail.due, checkedAt: new Date().toISOString() });
      } catch (error) {
        if (error instanceof CampusAuthRequired || error instanceof CampusSessionExpired) throw error;
        failures.push({ id, reason: campusErrorMessage(error) });
      }
    }
    const quizzes = readQuizzes && { complete: true, items: [] as Quiz[] };
    if (quizzes && readQuizzes) {
      for (const id of quizIds) {
        let quiz: Quiz;
        try {
          signal.throwIfAborted();
          quiz = quizFields(await read(`${MOODLE}/mod/quiz/view.php?id=${id}`), id, index.courseId);
        } catch (error) {
          signal.throwIfAborted();
          if (error instanceof CampusAuthRequired || error instanceof CampusSessionExpired) throw error;
          quizzes.complete = false;
          continue;
        }
        for (const [text, date] of [['opens_text', 'opens_at'], ['closes_text', 'closes_at']] as const) {
          try { quiz[date] = await readQuizzes(id, quiz[text], 'quiz'); }
          catch (error) {
            signal.throwIfAborted();
            if (error instanceof CampusAuthRequired || error instanceof CampusSessionExpired) throw error;
          }
        }
        quizzes.items.push(quiz);
      }
    }
    return { name, state: failures.length || assignments.some(task => task.submission === 'unknown') ? 'partial' : 'complete',
      ...index, assignments, failures, ...(quizzes && { quizzes }), durationMs: elapsed(start) };
  } catch (error) {
    if (error instanceof CampusAuthRequired || error instanceof CampusSessionExpired) throw error;
    return { name, state: 'failed', reason: campusErrorMessage(error), durationMs: elapsed(start) };
  }
}

type SemesterProgress = {
  completedCourses: ReadonlySet<string>;
  verifyDates?: boolean;
  includeQuizzes?: boolean;
  save: (key: string, course: CourseResult) => Promise<void>;
  saveSchedule?: (schedule: WeeklySchedule | null) => Promise<void>;
  saveAcademics?: (academic: AcademicRead) => Promise<void>;
};

export async function scanSemester(config: { nim: string; password: string }, transport: typeof fetch = fetch,
  signal = AbortSignal.timeout(105_000), progress?: SemesterProgress): Promise<ScanResult> {
  const start = performance.now();
  let session = new CampusSession(transport, signal);
  let stage = 'login SIAKAD';
  let recovered = false;
  let currentCourse: string | null = null;
  const read = async (url: string) => {
    const page = await session.read(url);
    if (!progress) return page;
    try { checkMoodleLogin(page); }
    catch (error) {
      if (!(error instanceof CampusSessionExpired) || recovered) throw error;
      recovered = true;
      session = new CampusSession(transport, signal);
      await openSpada(session, config.nim, config.password);
      // A new Moodle session redirects activity pages to enrolment until the course link has been opened again.
      if (currentCourse && currentCourse !== url) checkMoodleLogin(await session.read(currentCourse));
      const retried = await session.read(url);
      checkMoodleLogin(retried);
      return retried;
    }
    return page;
  };
  try {
    const saveSchedule = progress?.saveSchedule;
    const saveAcademics = progress?.saveAcademics;
    const spada = await openSpada(session, config.nim, config.password, current => { stage = current; }, (saveSchedule || saveAcademics) ? async home => {
      stage = 'jadwal perkuliahan SIAKAD';
      const schedule = await readSchedule(session, home);
      signal.throwIfAborted();
      await saveSchedule?.(schedule);
      if (saveAcademics) {
        stage = 'presensi, KRS, dan nilai SIAKAD';
        const academic = await readAcademics(session, home, schedule?.term ?? null);
        signal.throwIfAborted();
        await saveAcademics(academic);
      }
    } : undefined);
    stage = 'daftar kelas aktif Spada';
    const sources = discoverCourses(spada);
    const linkedAtMs = elapsed(start);
    const courses: CourseResult[] = [];
    const verifyDate = calendarReader(read);
    for (const course of sources) {
      stage = 'kelas dan aktivitas Moodle';
      if (progress) signal.throwIfAborted();
      const directId = course.state === 'linked' && course.url.origin === MOODLE ? course.url.searchParams.get('id') : null;
      if (directId && progress?.completedCourses.has(`moodle:${directId}`)) continue;
      currentCourse = course.state === 'linked' ? course.url.href : null;
      const result = await scanCourse(read, course, signal, progress?.includeQuizzes ? verifyDate : undefined);
      if (progress?.verifyDates && 'assignments' in result) {
        for (const task of result.assignments) {
          try { task.dueAt = await verifyDate(task.id, task.dueText); }
          catch (error) {
            signal.throwIfAborted();
            if (error instanceof CampusAuthRequired || error instanceof CampusSessionExpired) throw error;
            task.dueAt = null;
          }
        }
      }
      const id = 'courseId' in result ? result.courseId : directId;
      const key = id ? `moodle:${id}` : `spada:${course.name}`;
      await progress?.save(key, result);
      courses.push(result);
    }
    const state = courses.some(course => course.state === 'failed' || course.state === 'partial'
      || ('quizzes' in course && course.quizzes?.complete === false)) ? 'partial' : 'complete';
    return { state, linkedAtMs, courses, durationMs: elapsed(start) };
  } catch (error) {
    return { state: 'failed', stage, reason: campusErrorMessage(error), durationMs: elapsed(start),
      ...(progress && error instanceof CampusAuthRequired ? { reauthenticationRequired: true } : {}) };
  }
}

export function summarizeSemester(scan: ScanResult) {
  if (scan.state === 'failed') return scan;
  const checked = scan.courses.filter(course => 'assignments' in course);
  const assignments = checked.flatMap(course => course.assignments);
  const classes = scan.courses.map((course, index) => {
    const base = { number: index + 1, state: course.state, durationMs: course.durationMs };
    if (course.state === 'unlinked') return base;
    if (course.state === 'failed') return { ...base, reason: course.reason };
    return { ...base, listed: course.activityIds.length, read: course.assignments.length,
      failures: course.failures.length, duplicates: course.linkCount - course.activityIds.length };
  });
  return { state: scan.state, durationMs: scan.durationMs, linkedAtMs: scan.linkedAtMs, classes,
    tasks: { links: checked.reduce((sum, course) => sum + course.linkCount, 0),
      unique: new Set(checked.flatMap(course => course.activityIds)).size,
      read: assignments.length, failed: checked.reduce((sum, course) => sum + course.failures.length, 0),
      submitted: assignments.filter(task => task.submission === 'submitted').length,
      notSubmitted: assignments.filter(task => task.submission === 'not_submitted').length,
      draft: assignments.filter(task => task.submission === 'draft').length,
      unknown: assignments.filter(task => task.submission === 'unknown').length,
      noDue: assignments.filter(task => task.dueText === null).length } };
}
