import { CampusAuthRequired, CampusSession, verifyCampusIdentity } from '../src/campus.ts';
import { campusCredentials, credentialVault } from '../src/m3/credentials.ts';
import { reply } from '../src/m3/http.ts';
import { clearSessionCookie, createWebSession, sessionHash } from '../src/m3/session.ts';
import { isUuid, supabaseStore } from '../src/m3/supabase.ts';

const inputs = {
  login: ['action', 'nim', 'password', 'autoSync'],
  link: ['action', 'nim', 'password'],
  refresh: ['action'],
  disconnect: ['action'],
  logout: ['action'],
  compensation: ['action', 'term', 'title', 'done'],
  mark: ['action', 'id', 'done'],
};
const filled = (value: unknown, max: number) => typeof value === 'string' && value.trim() !== '' && value.length <= max;

const validAction = (action: unknown): action is keyof typeof inputs => typeof action === 'string' && Object.hasOwn(inputs, action);

export function memberApi(env: NodeJS.ProcessEnv, database: typeof fetch = fetch, campus: typeof fetch = fetch) {
  return async (request: Request): Promise<Response> => {
    if (env.BIRUS_CAMPUS_LOGIN_ENABLED !== '1') return reply(404);
    if (request.method !== 'GET' && request.method !== 'POST') return reply(405);
    const hash = sessionHash(request);

    try {
      if (request.method === 'GET') {
        if (!hash) return reply(401);
        const snapshot = await supabaseStore(env, database).rpc<object | null>('session_snapshot', { p_session_hash: hash });
        return snapshot ? reply(200, snapshot) : reply(401);
      }

      if (request.headers.get('Origin') !== new URL(request.url).origin) return reply(403);
      if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return reply(415);
      const text = await request.text();
      if (text.length > 4096) return reply(413);
      let input: Record<string, unknown>;
      try { input = JSON.parse(text); } catch { return reply(400); }
      if (!input || typeof input !== 'object' || Array.isArray(input) || !validAction(input.action)) return reply(400);
      const action = input.action;
      if (Object.keys(input).some(key => !inputs[action].includes(key))) return reply(400);
      if (action !== 'login' && !hash) return reply(401);
      const store = supabaseStore(env, database);

      if (action === 'logout') {
        await store.rpc('end_web_session', { p_session_hash: hash });
        return reply(204, null, clearSessionCookie());
      }
      if (action === 'disconnect') {
        return await store.rpc<boolean>('session_disconnect', { p_session_hash: hash }) ? reply(204) : reply(401);
      }
      if (action === 'compensation') {
        if (!filled(input.term, 60) || !filled(input.title, 200) || typeof input.done !== 'boolean') return reply(400);
        return await store.rpc<boolean>('compensation_check', { p_session_hash: hash, p_term: input.term,
          p_title: input.title, p_done: input.done }) ? reply(204) : reply(409, { error: 'Checklist kompen tidak dapat disimpan.' });
      }
      if (action === 'mark') {
        if (typeof input.id !== 'string' || !/^[1-9]\d{0,19}$/.test(input.id) || typeof input.done !== 'boolean') return reply(400);
        return await store.rpc<boolean>('task_mark', { p_session_hash: hash, p_assignment_id: input.id, p_done: input.done })
          ? reply(204) : reply(409, { error: 'Tanda selesai tidak dapat disimpan.' });
      }
      if (action === 'refresh') {
        const result = await store.rpc<{ jobId: string | null } | null>('session_refresh', { p_session_hash: hash });
        if (!result) return reply(401);
        return result.jobId ? reply(202, result) : reply(409, { error: 'Aktifkan sinkronisasi otomatis terlebih dahulu.' });
      }

      const credentials = campusCredentials(input);
      if (!credentials || (input.autoSync !== undefined && typeof input.autoSync !== 'boolean')) return reply(400);
      const vault = credentialVault(env.BIRUS_CREDENTIAL_KEY ?? '');
      const campusKey = vault.fingerprint(credentials.nim);
      const campusArgs = { p_campus_key: campusKey };
      const member = action === 'link' ? await store.rpc<{ userId: string; version: string } | null>(
        'session_member', { p_session_hash: hash, ...campusArgs }) : null;
      if (action === 'link' && (!member || !isUuid(member.userId) || !isUuid(member.version))) {
        return reply(403, { error: 'Akun SIAKAD harus cocok dengan sesi dasbor.' });
      }
      if (!await store.rpc<boolean>('allow_campus_attempt', campusArgs)) {
        return reply(429, { error: 'Terlalu banyak percobaan masuk. Coba lagi beberapa menit.' });
      }
      const campusSession = new CampusSession(campus, AbortSignal.timeout(35_000));
      try { await verifyCampusIdentity(campusSession, credentials.nim, credentials.password); }
      catch (error) {
        return error instanceof CampusAuthRequired ? reply(401, { error: 'SIAKAD belum mengonfirmasi akun ini.' })
          : reply(502, { error: 'SIAKAD belum dapat dihubungi atau diverifikasi.' });
      }

      if (member) {
        const saved = await store.rpc<boolean>('session_link', { p_session_hash: hash, p_user: member.userId,
          p_version: member.version, ...campusArgs, p_sealed: vault.seal(member.userId, credentials) });
        return saved ? reply(202, { status: 'queued' }) : reply(409, { error: 'Koneksi berubah. Periksa dasbor sebelum mencoba lagi.' });
      }

      const owner = await store.rpc<string>('campus_owner', campusArgs);
      if (!isUuid(owner)) throw new Error('Missing campus owner');
      const session = createWebSession();
      const autoSync = input.autoSync === true;
      const opened = await store.rpc<boolean>('open_web_session', { p_user: owner, ...campusArgs,
        p_session_hash: session.hash, p_sealed: autoSync ? vault.seal(owner, credentials) : null });
      if (!opened) return reply(409, { error: 'Sesi tidak dapat dibuat. Coba masuk kembali.' });
      return reply(200, { status: autoSync ? 'queued' : 'signed_in' }, session.cookie);
    } catch {
      return reply(503, { error: 'Layanan anggota belum tersedia.' });
    }
  };
}

export default { fetch: memberApi(process.env) };
