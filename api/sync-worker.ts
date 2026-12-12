import { createHash, timingSafeEqual } from 'node:crypto';
import { scanSemester } from '../src/m2.ts';
import type { CourseResult } from '../src/m2.ts';
import { credentialVault } from '../src/m3/credentials.ts';
import { bearer, reply } from '../src/m3/http.ts';
import { supabaseStore } from '../src/m3/supabase.ts';

export type Claim = { user_id: string; token: string; sealed: string; completed_courses: string[] };
export type SyncOutcome = 'complete' | 'partial' | 'failed' | 'reconnect' | 'interrupted';

function coursePayload(key: string, course: CourseResult) {
  const assignments = 'assignments' in course ? course.assignments.map(task => ({ id: task.id, title: task.title,
    submission: task.submission, status_text: task.statusText, grading_text: task.gradingText,
    due_text: task.dueText, due_at: task.dueAt ?? null, checked_at: task.checkedAt })) : [];
  return { key, name: course.name, state: course.state, listed: 'activityIds' in course ? course.activityIds : [], assignments,
    ...('quizzes' in course && { quizzes: course.quizzes }) };
}

const hash = (value: string) => createHash('sha256').update(value).digest();

// Runs one claimed job until it finishes, loses its lease, or reaches the campus time limit.
export async function runClaim(env: NodeJS.ProcessEnv, store: ReturnType<typeof supabaseStore>, job: Claim,
  campus: typeof fetch = fetch): Promise<SyncOutcome> {
  const vault = credentialVault(env.BIRUS_CREDENTIAL_KEY ?? '');
  const lease = { p_user: job.user_id, p_token: job.token };
  const revoked = new AbortController();
  let checking = false;
  let academicsWriteFailed = false;
  const heartbeat = setInterval(async () => {
    if (checking || revoked.signal.aborted) return;
    checking = true;
    try {
      if (!await store.rpc<boolean>('lease_active', lease)) revoked.abort();
    } catch {
      revoked.abort();
    } finally {
      checking = false;
    }
  }, 4_000);

  try {
    const credentials = vault.open(job.user_id, job.sealed);
    const signal = AbortSignal.any([AbortSignal.timeout(95_000), revoked.signal]);
    const result = await scanSemester(credentials, campus, signal, {
      completedCourses: new Set(job.completed_courses),
      verifyDates: true,
      includeQuizzes: true,
      async saveSchedule(schedule) {
        if (!await store.rpc<boolean>('save_schedule', { ...lease, p_schedule: schedule })) {
          revoked.abort();
          throw new Error('Lease lost');
        }
      },
      async saveAcademics({ attendance, krs, grades }) {
        let saved;
        try {
          saved = await store.rpc<boolean>('save_academics', { ...lease, p_attendance: attendance, p_krs: krs, p_grades: grades });
        } catch {
          academicsWriteFailed = true;
          return;
        }
        if (!saved) {
          revoked.abort();
          throw new Error('Lease lost');
        }
      },
      async save(key, course) {
        if (!await store.rpc<boolean>('save_course', { ...lease, p_course: coursePayload(key, course) })) {
          revoked.abort();
          throw new Error('Lease lost');
        }
      },
    });
    if (revoked.signal.aborted) return 'interrupted';
    const state = result.state === 'failed' && result.reauthenticationRequired ? 'reconnect'
      : result.state === 'complete' && academicsWriteFailed ? 'partial' : result.state;
    return await store.rpc<boolean>('finish', { ...lease, p_state: state }) ? state : 'interrupted';
  } finally {
    clearInterval(heartbeat);
  }
}

export function workerApi(env: NodeJS.ProcessEnv, database: typeof fetch = fetch, campus: typeof fetch = fetch) {
  return async (request: Request): Promise<Response> => {
    if (env.BIRUS_M3_ENABLED !== '1') return reply(404);
    if (request.method !== 'POST') return reply(405);
    const token = bearer(request);
    if (!env.BIRUS_WORKER_SECRET || env.BIRUS_WORKER_SECRET.length < 32) return reply(503);
    if (!token || !timingSafeEqual(hash(token), hash(env.BIRUS_WORKER_SECRET))) return reply(401);

    try {
      const store = supabaseStore(env, database);
      const job = await store.rpc<Claim | null>('claim');
      if (!job) return reply(204);
      return reply(200, { status: await runClaim(env, store, job, campus) });
    } catch {
      return reply(503, { error: 'Sinkronisasi belum dapat dijalankan.' });
    }
  };
}

export default { fetch: workerApi(process.env) };
