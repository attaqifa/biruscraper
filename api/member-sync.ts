import { reply } from '../src/m3/http.ts';
import { sessionHash } from '../src/m3/session.ts';
import { supabaseStore } from '../src/m3/supabase.ts';
import { runClaim, type Claim } from './sync-worker.ts';

// A browser may wake only its own already queued job. Claims, leases and retries stay in PostgreSQL.
export async function runMemberSync(request: Request) {
  if (process.env.BIRUS_M3_ENABLED !== '1' || process.env.BIRUS_CAMPUS_LOGIN_ENABLED !== '1') return reply(404);
  if (request.method !== 'POST') return reply(405);
  if (request.headers.get('Origin') !== new URL(request.url).origin) return reply(403);
  const hash = sessionHash(request);
  if (!hash) return reply(401);
  try {
    const store = supabaseStore(process.env);
    const job = await store.rpc<Claim | null>('session_claim', { p_session_hash: hash });
    if (!job) return reply(202, { status: 'waiting' });
    return reply(200, { status: await runClaim(process.env, store, job) });
  } catch {
    return reply(503, { error: 'Pembaruan terhenti. Periksa koneksi lalu coba lagi.' });
  }
}

export default { fetch: runMemberSync };
