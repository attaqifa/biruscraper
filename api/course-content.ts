import { CampusAuthRequired, CampusSession, MOODLE } from '../src/campus.ts';
import { assetId, courseSections, materialAsset, materialDetail, moodleId, openCourse } from '../src/course-content.ts';
import { scanMaterial } from '../src/material-tasks.ts';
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

export function courseContentApi(env: NodeJS.ProcessEnv, database: typeof fetch = fetch, campus: typeof fetch = fetch) {
  return async (request: Request) => {
    if (env.BIRUS_CAMPUS_LOGIN_ENABLED !== '1') return reply(404);
    if (request.method !== 'GET') return reply(405);
    const site = request.headers.get('Sec-Fetch-Site');
    if (site && site !== 'same-origin' && site !== 'none') return reply(403);
    const hash = sessionHash(request);
    if (!hash) return dashboardEnded();

    const params = new URL(request.url).searchParams;
    const courseId = params.get('course');
    const item = params.get('item');
    const file = params.get('file');
    const mode = params.get('mode');
    if (!courseId || !moodleId.test(courseId) || (item !== null && !moodleId.test(item))
      || (file !== null && (!item || (file !== 'main' && !assetId.test(file)))) || (mode !== null && (mode !== 'scan' || !file))) return reply(400);

    try {
      const access = await supabaseStore(env, database).rpc<{
        owner: string; connection: string; available: boolean; sealed: string | null;
      } | null>('course_content_access', { p_session_hash: hash, p_course_id: courseId });
      if (!access) return dashboardEnded();
      if (!access.available) return reply(404, { error: 'Mata kuliah ini tidak tersedia di agenda.' });
      if (access.connection === 'reconnect') return loginEnded();
      if (access.connection !== 'connected' || !access.sealed) {
        return reply(409, { error: 'Hubungkan akun SIAKAD dari menu Akun untuk membuka materi.' });
      }

      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(50_000)]);
      const credentials = credentialVault(env.BIRUS_CREDENTIAL_KEY ?? '').open(access.owner, access.sealed);
      const session = new CampusSession(campus, signal);
      const page = await openCourse(session, credentials, courseId);
      const sections = courseSections(page, courseId);
      if (!item) return reply(200, { sections });
      const entry = sections.flatMap(section => section.items).find(material => material.id === item);
      if (!entry?.href) return reply(404, { error: 'Materi ini sudah dipindahkan atau tidak tersedia di Moodle.' });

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
        const detail = materialDetail(await session.read(entry.href), courseId, { id: entry.id, kind: entry.kind });
        if (!detail) return reply(404, { error: 'Isi materi tidak tersedia. Periksa halaman di Moodle.' });
        if (!file) return reply(200, { ...detail, files: detail.files.map(({ id, name }) => ({ id, name })) });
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
      return mode === 'scan' ? reply(200, await scanMaterial(upstream, asset.name, signal)) : downloadReply(upstream.body, asset.name);
    } catch (error) {
      return error instanceof CampusAuthRequired ? loginEnded() : reply(503, { error: 'Materi belum dapat diambil dari Moodle. Coba lagi.' });
    }
  };
}

export default { fetch: courseContentApi(process.env) };
