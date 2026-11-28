import { CampusAuthRequired, CampusSession, verifyCampusIdentity } from '../src/campus.ts';
import { campusCredentials, credentialVault } from '../src/m3/credentials.ts';
import { bearer, reply } from '../src/m3/http.ts';
import { supabaseStore } from '../src/m3/supabase.ts';

export function memberApi(env: NodeJS.ProcessEnv, database: typeof fetch = fetch, campus: typeof fetch = fetch) {
  return async (request: Request): Promise<Response> => {
    if (env.BIRUS_M3_ENABLED !== '1') return reply(404);
    if (request.method !== 'GET' && request.method !== 'POST') return reply(405);
    const token = bearer(request);
    if (!token) return reply(401);

    try {
      const store = supabaseStore(env, database);
      const user = await store.member(token);
      if (!user) return reply(401);
      if (!user.version) return reply(403);
      if (request.method === 'GET') {
        const snapshot = await store.snapshot(token);
        return snapshot ? reply(200, snapshot) : reply(403);
      }

      if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return reply(415);
      const text = await request.text();
      if (text.length > 4096) return reply(413);
      let input: Record<string, unknown>;
      try { input = JSON.parse(text); } catch { return reply(400); }
      if (!input || typeof input !== 'object' || Array.isArray(input)) return reply(400);
      const allowed = input.action === 'link' ? ['action', 'nim', 'password'] : ['action'];
      if (Object.keys(input).some(key => !allowed.includes(key))) return reply(400);

      if (input.action === 'disconnect') {
        return await store.rpc<boolean>('disconnect', { p_user: user.id }) ? reply(204) : reply(409);
      }
      if (input.action === 'refresh') {
        const jobId = await store.rpc<string | null>('request_sync', { p_user: user.id });
        return jobId ? reply(202, { jobId }) : reply(409, { error: 'Hubungkan akun kampus terlebih dahulu.' });
      }
      if (input.action !== 'link') return reply(400);

      const credentials = campusCredentials(input);
      if (!credentials) return reply(400);
      const vault = credentialVault(env.BIRUS_CREDENTIAL_KEY ?? '');
      const session = new CampusSession(campus, AbortSignal.timeout(35_000));
      try { await verifyCampusIdentity(session, credentials.nim, credentials.password); }
      catch (error) {
        return error instanceof CampusAuthRequired ? reply(422, { error: 'SIAKAD belum mengonfirmasi akun ini.' })
          : reply(502, { error: 'SIAKAD belum dapat dihubungi atau diverifikasi.' });
      }
      const saved = await store.rpc<boolean>('link', { p_user: user.id, p_version: user.version,
        p_campus_key: vault.fingerprint(credentials.nim), p_sealed: vault.seal(user.id, credentials) });
      return saved ? reply(202, { status: 'queued' }) : reply(409, { error: 'Koneksi berubah atau akun kampus tidak dapat ditautkan.' });
    } catch {
      return reply(503, { error: 'Layanan anggota belum tersedia.' });
    }
  };
}

export default { fetch: memberApi(process.env) };
