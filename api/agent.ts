import { courseContentApi } from './course-content.ts';
import { openAssignmentContent } from '../src/assignments.ts';
import { CampusAuthRequired, CampusSession, MOODLE } from '../src/campus.ts';
import { readMaterialText } from '../src/material-tasks.ts';
import { agentTokenHash } from '../src/m3/agent-token.ts';
import { credentialVault } from '../src/m3/credentials.ts';
import { reply } from '../src/m3/http.ts';
import { supabaseStore } from '../src/m3/supabase.ts';

const taskId = /^[1-9]\d{0,19}$/;
const fileId = /^[A-Za-z0-9_-]{43}$/;
const denied = () => reply(401, { error: 'Token agen tidak valid, sudah dicabut, atau kedaluwarsa. Buat token baru dari menu Akun.' });
const expired = () => reply(409, { error: 'Sesi kampus berakhir. Hubungkan kembali akun SIAKAD dari menu Akun di dasbor.' });
const limited = (retryAt?: string) => {
  const minutes = Math.min(10, Math.max(1, Math.ceil((Date.parse(retryAt ?? '') - Date.now()) / 60_000) || 10));
  const response = reply(429, { error: `Batas baca Moodle tercapai (10 pembacaan baru per 10 menit) agar akun SIAKAD tetap aman. `
    + `Coba lagi dalam ${minutes} menit. Yang sudah pernah dibaca tetap bisa dibuka.` });
  response.headers.set('Retry-After', String(minutes * 60));
  return response;
};

/** Read-only API for a local agent. Campus passwords and cookies stay on this server. */
export function agentApi(env: NodeJS.ProcessEnv, database: typeof fetch = fetch, campus: typeof fetch = fetch) {
  const materials = courseContentApi(env, database, campus, { agent: true });
  return async (request: Request): Promise<Response> => {
    if (env.BIRUS_CAMPUS_LOGIN_ENABLED !== '1') return reply(404);
    if (request.method !== 'GET') return reply(405);
    const hash = agentTokenHash(request);
    if (!hash) return denied();
    const params = new URL(request.url).searchParams;
    const op = params.get('op');
    // Keeps a key in use from expiring. Never blocks the read itself.
    await supabaseStore(env, database).rpc('agent_touch', { p_token_hash: hash }).catch(() => {});
    if (op === 'course-materials') return materials(request);
    const id = params.get('id');
    const file = params.get('file');

    try {
      const store = supabaseStore(env, database);
      if (op === 'agenda') {
        const snapshot = await store.rpc<object | null>('agent_snapshot', { p_token_hash: hash });
        return snapshot ? reply(200, snapshot) : denied();
      }
      if (op === 'schedule') {
        const schedule = await store.rpc<object | null>('agent_schedule', { p_token_hash: hash });
        return schedule ? reply(200, schedule) : denied();
      }
      if ((op !== 'assignment' && op !== 'attachment') || !id || !taskId.test(id)
        || (op === 'attachment' ? !file || !fileId.test(file) : file !== null)) return reply(400);

      const access = await store.rpc<{ owner: string; connection: string; courseId: string | null; sealed: string | null } | null>(
        'agent_assignment_access', { p_token_hash: hash, p_assignment_id: id });
      if (!access) return denied();
      if (!access.courseId || !taskId.test(access.courseId)) return reply(404, { error: 'Tugas ini tidak ada di agenda.' });
      if (access.connection === 'reconnect') return expired();
      if (access.connection !== 'connected' || !access.sealed) {
        return reply(409, { error: 'Aktifkan sinkronisasi dari menu Akun agar instruksi dan lampiran bisa dibaca.' });
      }
      // Reuse a recent read when possible; otherwise each campus read takes one slot of the member's window.
      const key = op === 'attachment' ? file! : '';
      const read = await store.rpc<{ cached?: object; allowed?: boolean; retryAt?: string } | null>('agent_read',
        { p_token_hash: hash, p_assignment_id: id, p_file_id: key });
      if (!read) return denied();
      if (read.cached) return reply(200, read.cached);
      if (!read.allowed) return limited(read.retryAt);
      const save = async (body: object) => {
        await store.rpc('agent_save_read', { p_token_hash: hash, p_assignment_id: id, p_file_id: key, p_body: body }).catch(() => {});
        return reply(200, body);
      };

      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(50_000)]);
      const credentials = credentialVault(env.BIRUS_CREDENTIAL_KEY ?? '').open(access.owner, access.sealed);
      const session = new CampusSession(campus, signal);
      const detail = await openAssignmentContent(session, credentials, id, access.courseId);
      if (!detail) return reply(404, { error: 'Tugas ini sudah tidak tersedia di Moodle.' });
      const link = `${MOODLE}/mod/assign/view.php?id=${id}`;
      if (op === 'assignment') {
        return save({ id, link, instructions: detail.instructions,
          attachments: detail.attachments.map(({ id, name }) => ({ id, name })) });
      }

      const attachment = detail.attachments.find(candidate => candidate.id === file);
      if (!attachment) return reply(404, { error: 'Lampiran sudah dipindahkan atau tidak tersedia.' });
      const upstream = await session.readAssignmentFile(attachment.url);
      const disposition = upstream.headers.get('Content-Disposition') ?? '';
      if (upstream.status !== 200 || !upstream.body
        || (!/^attachment\b/i.test(disposition) && /^text\/html\b/i.test(upstream.headers.get('Content-Type') ?? ''))) {
        await upstream.body?.cancel();
        const location = URL.parse(upstream.headers.get('Location') ?? '', MOODLE);
        if (upstream.status === 401 || (location?.origin === MOODLE && location.pathname === '/login/index.php')) return expired();
        return upstream.status >= 500 ? reply(502, { error: 'Moodle gagal mengirim lampiran. Coba lagi.' })
          : reply(404, { error: 'Lampiran sudah dipindahkan atau tidak tersedia.' });
      }
      const content = await readMaterialText(upstream, attachment.name, signal);
      if (!content) return reply(415, { name: attachment.name, link,
        error: 'Format ini belum bisa dibaca sebagai teks. Dukungan: PDF teks, DOCX, PPTX, TXT, MD, CSV.' });
      return save({ name: attachment.name, link, ...content });
    } catch (error) {
      if (error instanceof CampusAuthRequired) return expired();
      return reply(503, { error: 'Data belum dapat diambil. Coba lagi.' });
    }
  };
}

export default { fetch: agentApi(process.env) };
