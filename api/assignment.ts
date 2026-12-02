import { openAssignmentContent } from '../src/assignments.ts';
import { CampusAuthRequired, CampusSession, MOODLE } from '../src/campus.ts';
import { credentialVault } from '../src/m3/credentials.ts';
import { reply } from '../src/m3/http.ts';
import { sessionHash } from '../src/m3/session.ts';
import { supabaseStore } from '../src/m3/supabase.ts';

const taskId = /^[1-9]\d{0,19}$/;
const fileId = /^[A-Za-z0-9_-]{43}$/;
const expired = () => reply(409, { error: 'Sesi kampus berakhir. Hubungkan kembali akun SIAKAD dari menu Akun.' });
const unavailable = () => reply(404, { error: 'Lampiran sudah dipindahkan atau tidak tersedia. Periksa tugas di Moodle.' });

export function assignmentApi(env: NodeJS.ProcessEnv, database: typeof fetch = fetch, campus: typeof fetch = fetch) {
  return async (request: Request): Promise<Response> => {
    if (env.BIRUS_CAMPUS_LOGIN_ENABLED !== '1') return reply(404);
    if (request.method !== 'GET') return reply(405);
    const site = request.headers.get('Sec-Fetch-Site');
    if (site && site !== 'same-origin' && site !== 'none') return reply(403);
    const hash = sessionHash(request);
    if (!hash) return reply(401, { error: 'Sesi dasbor berakhir. Muat ulang halaman lalu masuk kembali.' });
    const params = new URL(request.url).searchParams;
    const id = params.get('id');
    const file = params.get('file');
    if (!id || !taskId.test(id) || (file !== null && !fileId.test(file))) return reply(400);

    try {
      const access = await supabaseStore(env, database).rpc<{
        owner: string; connection: string; courseId: string | null; sealed: string | null;
      } | null>('assignment_access', { p_session_hash: hash, p_assignment_id: id });
      if (!access) return reply(401, { error: 'Sesi dasbor berakhir. Muat ulang halaman lalu masuk kembali.' });
      if (!access.courseId || !taskId.test(access.courseId)) return reply(404, { error: 'Tugas ini sudah tidak tersedia di agenda.' });
      if (access.connection === 'reconnect') return expired();
      if (access.connection !== 'connected' || !access.sealed) {
        return reply(409, { error: 'Aktifkan sinkronisasi dari menu Akun untuk membaca instruksi dan mengunduh lampiran.' });
      }
      const credentials = credentialVault(env.BIRUS_CREDENTIAL_KEY ?? '').open(access.owner, access.sealed);
      const session = new CampusSession(campus, AbortSignal.any([request.signal, AbortSignal.timeout(45_000)]));
      const detail = await openAssignmentContent(session, credentials, id, access.courseId);
      if (!detail) return reply(404, { error: 'Tugas ini sudah tidak tersedia di Moodle.' });
      if (file === null) return reply(200, { instructions: detail.instructions,
        attachments: detail.attachments.map(({ id, name }) => ({ id, name })) });

      const attachment = detail.attachments.find(candidate => candidate.id === file);
      if (!attachment) return unavailable();
      const upstream = await session.readAssignmentFile(attachment.url);
      const mime = upstream.headers.get('Content-Type') ?? '';
      const disposition = upstream.headers.get('Content-Disposition') ?? '';
      if (upstream.status !== 200 || !upstream.body || (!/^attachment\b/i.test(disposition) && /^text\/html\b/i.test(mime))) {
        await upstream.body?.cancel();
        const location = URL.parse(upstream.headers.get('Location') ?? '', MOODLE);
        if (upstream.status === 401 || (location?.origin === MOODLE && location.pathname === '/login/index.php')) return expired();
        if (upstream.status >= 500) return reply(502, { error: 'Moodle gagal mengirim lampiran. Coba lagi.' });
        return unavailable();
      }
      return new Response(upstream.body, { headers: {
        'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(attachment.name).replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16))}`,
      } });
    } catch (error) {
      if (error instanceof CampusAuthRequired) return expired();
      return reply(503, { error: 'Detail tugas belum dapat diambil dari Moodle. Coba lagi.' });
    }
  };
}

export default { fetch: assignmentApi(process.env) };
