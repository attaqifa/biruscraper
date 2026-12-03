import { createHash } from 'node:crypto';
import { agentTokenHash } from '../src/m3/agent-token.ts';
import { CampusAuthRequired, CampusSession, MOODLE } from '../src/campus.ts';
import { assetId, courseSections, materialAsset, materialDetail, moodleId, openCourse } from '../src/course-content.ts';
import { readMaterialText, scanMaterial } from '../src/material-tasks.ts';
import { credentialVault } from '../src/m3/credentials.ts';
import { downloadReply, reply } from '../src/m3/http.ts';
import { sessionHash } from '../src/m3/session.ts';
import { supabaseStore } from '../src/m3/supabase.ts';

const missingFile = () => reply(404, { error: 'File sudah dipindahkan atau tidak tersedia. Buka materi di Moodle.' });
const loginEnded = () => reply(409, { error: 'Sesi kampus berakhir. Hubungkan kembali akun SIAKAD dari menu Akun.' });
const dashboardEnded = () => reply(401, { error: 'Sesi dasbor berakhir. Muat ulang halaman lalu masuk kembali.' });

function isExpired(response: Response) {
  const location = URL.parse(response.headers.get('Location') ?? '', MOODLE);
  return response.status === 401 || (location?.origin === MOODLE && location.pathname === '/login/index.php');
}

export function courseContentApi(env: NodeJS.ProcessEnv, database: typeof fetch = fetch, campus: typeof fetch = fetch,
  { agent = false }: { agent?: boolean } = {}) {
  return async (request: Request) => {
    if (env.BIRUS_CAMPUS_LOGIN_ENABLED !== '1') return reply(404);
    if (request.method !== 'GET') return reply(405);
    const site = request.headers.get('Sec-Fetch-Site');
    if (site && site !== 'same-origin' && site !== 'none') return reply(403);
    const hash = agent ? agentTokenHash(request) : sessionHash(request);
    const denied = () => agent ? reply(401, { error: 'Token agen tidak valid, kedaluwarsa, atau sudah dicabut.' }) : dashboardEnded();
    if (!hash) return denied();

    const params = new URL(request.url).searchParams;
    const courseId = params.get('course');
    const item = params.get('item');
    const file = params.get('file');
    const mode = params.get('mode');
    const window = params.get('window');
    if (agent ? mode !== null || (window !== null && (!file || (window !== 'first' && window !== 'last'))) : window !== null) return reply(400);
    if (!courseId || !moodleId.test(courseId) || (item !== null && !moodleId.test(item))
      || (file !== null && (!item || (file !== 'main' && !assetId.test(file)))) || (mode !== null && (mode !== 'scan' || !file))) return reply(400);

    try {
      const store = supabaseStore(env, database);
      const access = await store.rpc<{
        owner: string; connection: string; available: boolean; sealed: string | null; materialsEnabled?: boolean;
      } | null>(agent ? 'agent_course_content_access' : 'course_content_access',
        agent ? { p_token_hash: hash, p_course_id: courseId } : { p_session_hash: hash, p_course_id: courseId });
      if (!access) return denied();
      if (agent && !access.materialsEnabled) return reply(403, { error: 'Buat kunci akses baru dari menu Akun untuk memberi asisten izin membaca materi.' });
      if (!access.available) return reply(404, { error: 'Mata kuliah ini tidak tersedia di agenda.' });
      if (access.connection === 'reconnect') return loginEnded();
      if (access.connection !== 'connected' || !access.sealed) {
        return reply(409, { error: 'Hubungkan akun SIAKAD dari menu Akun untuk membuka materi.' });
      }

      if (agent) {
        // Share the existing per-member campus budget; never store course text in the agent read cache.
        const key = createHash('sha256').update(`course-material:${courseId}:${item ?? ''}:${file ?? ''}`).digest('base64url');
        const read = await store.rpc<{ allowed?: boolean } | null>('agent_read',
          { p_token_hash: hash, p_assignment_id: courseId, p_file_id: key });
        if (!read) return denied();
        if (!read.allowed) return reply(429, { error: 'Batas baca Moodle tercapai (10 pembacaan baru per 10 menit). Coba lagi nanti.' });
      }
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(50_000)]);
      const credentials = credentialVault(env.BIRUS_CREDENTIAL_KEY ?? '').open(access.owner, access.sealed);
      const session = new CampusSession(campus, signal);
      const page = await openCourse(session, credentials, courseId);
      const sections = courseSections(page, courseId);
      if (!item) return reply(200, { sections });
      const entry = sections.flatMap(section => section.items).find(material => material.id === item);
      if (!entry) return reply(404, { error: 'Materi ini sudah dipindahkan atau tidak tersedia di Moodle.' });
      if (agent && !file && entry.kind === 'resource' && entry.href) {
        return reply(200, { title: entry.title, kind: entry.kind, link: entry.href, hints: entry.hints,
          files: [{ id: 'main', name: entry.title }] });
      }
      if (agent && !file && entry.kind !== 'folder' && entry.kind !== 'page') {
        return reply(200, { title: entry.title, kind: entry.kind, link: entry.href, hints: entry.hints,
          embedded: entry.embedded, files: [], coverage: 'Hanya catatan dari halaman mata kuliah; isi tautan lain tidak dibuka.' });
      }
      if (!entry.href) return reply(404, { error: 'Materi ini sudah dipindahkan atau tidak tersedia di Moodle.' });

      let asset;
      if (entry.kind === 'resource' && file === 'main') {
        const target = new URL(`${entry.href}&redirect=1`);
        const response = await session.readCourseAsset(target);
        const location = response.headers.get('Location');
        await response.body?.cancel();
        if (isExpired(response)) return loginEnded();
        if (response.status >= 500) return reply(502, { error: 'Moodle gagal membuka file. Coba lagi.' });
        asset = response.status >= 300 && response.status < 400 && location ? materialAsset(location, target, 'resource') : null;
      } else if (entry.kind === 'folder' || entry.kind === 'page') {
        const detail = materialDetail(await session.read(entry.href), courseId, { id: entry.id, kind: entry.kind }, agent);
        if (!detail) return reply(404, { error: 'Isi materi tidak tersedia. Periksa halaman di Moodle.' });
        if (!file) return reply(200, { ...(agent ? { title: entry.title, kind: entry.kind, link: entry.href } : {}),
          ...detail, files: detail.files.map(({ id, name }) => ({ id, name })) });
        asset = detail.files.find(candidate => candidate.id === file);
      }
      if (!asset) return missingFile();
      const upstream = await session.readCourseAsset(asset.url);
      const html = /^text\/html\b/i.test(upstream.headers.get('Content-Type') ?? '');
      const attachment = /^attachment\b/i.test(upstream.headers.get('Content-Disposition') ?? '');
      if (upstream.status !== 200 || !upstream.body || (html && !attachment)) {
        await upstream.body?.cancel();
        if (isExpired(upstream)) return loginEnded();
        return upstream.status >= 500 ? reply(502, { error: 'Moodle gagal mengirim file. Coba lagi.' }) : missingFile();
      }
      if (agent) {
        const content = await readMaterialText(upstream, asset.name, signal, window === 'first' ? 'first' : 'last');
        return content ? reply(200, { name: asset.name, link: entry.href, ...content })
          : reply(415, { error: 'Format belum didukung. Gunakan PDF teks, DOCX, PPTX, TXT, MD, atau CSV.' });
      }
      return mode === 'scan' ? reply(200, await scanMaterial(upstream, asset.name, signal)) : downloadReply(upstream.body, asset.name);
    } catch (error) {
      return error instanceof CampusAuthRequired ? loginEnded() : reply(503, { error: 'Materi belum dapat diambil dari Moodle. Coba lagi.' });
    }
  };
}

export default { fetch: courseContentApi(process.env) };
