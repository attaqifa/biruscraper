import { createHash, timingSafeEqual } from 'node:crypto';
import { scanSemester } from '../src/m2.ts';
import type { CourseResult } from '../src/m2.ts';
import { credentialVault } from '../src/m3/credentials.ts';
import { bearer, reply } from '../src/m3/http.ts';
import { supabaseStore } from '../src/m3/supabase.ts';

type Claim = { user_id: string; token: string; sealed: string; completed_courses: string[] };

function coursePayload(key: string, course: CourseResult) {
  const assignments = 'assignments' in course ? course.assignments.map(task => ({ id: task.id, title: task.title,
    submission: task.submission, status_text: task.statusText, grading_text: task.gradingText,
    due_text: task.dueText, checked_at: task.checkedAt })) : [];
  return { key, name: course.name, state: course.state, listed: 'activityIds' in course ? course.activityIds : [], assignments };
}

const hash = (value: string) => createHash('sha256').update(value).digest();

export function workerApi(env: NodeJS.ProcessEnv, database: typeof fetch = fetch, campus: typeof fetch = fetch) {
  return async (request: Request): Promise<Response> => {
    if (env.BIRUS_M3_ENABLED !== '1') return reply(404);
    if (request.method !== 'POST') return reply(405);
    const token = bearer(request);
    if (!env.BIRUS_WORKER_SECRET || env.BIRUS_WORKER_SECRET.length < 32) return reply(503);
    if (!token || !timingSafeEqual(hash(token), hash(env.BIRUS_WORKER_SECRET))) return reply(401);

    try {
      const store = supabaseStore(env, database);
      const vault = credentialVault(env.BIRUS_CREDENTIAL_KEY ?? '');
      const job = await store.rpc<Claim | null>('claim');
      if (!job) return reply(204);
      const lease = { p_user: job.user_id, p_token: job.token };
      const revoked = new AbortController();
      let checking = false;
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
          async save(key, course) {
            if (!await store.rpc<boolean>('save_course', { ...lease, p_course: coursePayload(key, course) })) {
              revoked.abort();
              throw new Error('Lease lost');
            }
          },
        });
        if (revoked.signal.aborted) return reply(200, { status: 'interrupted' });
        const state = result.state === 'failed' && result.reauthenticationRequired ? 'reconnect' : result.state;
        const saved = await store.rpc<boolean>('finish', { ...lease, p_state: state });
        return reply(200, { status: saved ? state : 'interrupted' });
      } finally {
        clearInterval(heartbeat);
      }
    } catch {
      return reply(503, { error: 'Sinkronisasi belum dapat dijalankan.' });
    }
  };
}

export default { fetch: workerApi(process.env) };
