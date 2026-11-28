import { campusForm, escapeHtml, probeHeaders, probePage } from '../src/browser-probe.ts';
import { MOODLE, SIAKAD } from '../src/campus.ts';
import { sessionHash } from '../src/m3/session.ts';
import { supabaseStore } from '../src/m3/supabase.ts';
import { runClaim } from './sync-worker.ts';
import type { Claim, SyncOutcome } from './sync-worker.ts';
import member from './member.ts';

const path = '/api/campus-login-preview';
const page = (body: string, status = 200) => probePage('Uji masuk dengan SIAKAD', body, status);
const consent = `<p><label><input type="checkbox" name="autoSync" value="on"> Simpan kredensial terenkripsi dan aktifkan sinkronisasi otomatis</label></p>
    <button type="submit">Jalankan uji</button>`;
const form = campusForm(path, 'Masukkan akun SIAKAD milik Anda. Tanpa centang persetujuan, kata sandi hanya digunakan untuk memverifikasi login dan tidak disimpan.')
  .replace('<button type="submit">Jalankan uji</button>', consent);
const button = (action: string, label: string) =>
  `<form method="post" action="${path}"><input type="hidden" name="action" value="${action}"><button type="submit">${label}</button></form>`;

const loginErrors = new Map([
  [400, 'Periksa NIM dan kata sandi yang dimasukkan.'],
  [401, 'SIAKAD belum menyetujui login. Periksa kredensial atau kebutuhan verifikasi tambahan.'],
  [429, 'Terlalu banyak percobaan masuk. Coba lagi beberapa menit.'],
  [502, 'Koneksi ke SIAKAD belum dapat diverifikasi. Coba lagi nanti.'],
]);
const outcomes = new Map<string, string>([
  ['complete', 'Sinkronisasi selesai untuk semua kelas.'],
  ['partial', 'Sinkronisasi selesai dengan sebagian kelas atau tugas belum terbaca.'],
  ['failed', 'Sinkronisasi gagal. Percobaan berikutnya melanjutkan kelas yang belum selesai.'],
  ['reconnect', 'SIAKAD menolak login ulang. Hubungkan akun kembali.'],
  ['interrupted', 'Sinkronisasi terhenti karena izin pekerjaan berakhir.'],
  ['busy', 'Belum ada pekerjaan yang dapat dijalankan. Pekerjaan mungkin sedang berjalan atau menunggu jadwal.'],
  ['not_connected', 'Sinkronisasi otomatis belum aktif untuk akun ini.'],
  ['unavailable', 'Sinkronisasi belum dapat dijalankan.'],
  ['disconnected', 'Koneksi diputus. Kredensial terenkripsi dan pekerjaan sinkronisasi dihapus.'],
]);

type Snapshot = {
  account?: { connection?: string; sync?: string; last_attempt_at?: string | null; last_complete_at?: string | null };
  courses?: { state?: string }[];
  assignments?: { submission?: string; due_text?: string | null }[];
};

const count = <T>(items: T[], test: (item: T) => boolean) => items.filter(test).length;
const time = (value?: string | null) => value ? escapeHtml(new Date(value).toISOString()) : '–';

function summary(snapshot: Snapshot) {
  const account = snapshot.account ?? {};
  const courses = Array.isArray(snapshot.courses) ? snapshot.courses : [];
  const tasks = Array.isArray(snapshot.assignments) ? snapshot.assignments : [];
  const rows: [string, string | number][] = [
    ['Koneksi', escapeHtml(account.connection ?? '–')],
    ['Status sinkronisasi', escapeHtml(account.sync ?? '–')],
    ['Percobaan terakhir', time(account.last_attempt_at)],
    ['Selesai lengkap terakhir', time(account.last_complete_at)],
    ['Kelas tersimpan', courses.length],
    ['Kelas lengkap / sebagian / gagal / belum tertaut', ['complete', 'partial', 'failed', 'unlinked']
      .map(state => count(courses, course => course.state === state)).join(' / ')],
    ['Tugas tersimpan', tasks.length],
    ['Terkumpul / belum ada pengumpulan / draf / belum dikenali', ['submitted', 'not_submitted', 'draft', 'unknown']
      .map(state => count(tasks, task => task.submission === state)).join(' / ')],
    ['Tanpa tenggat', count(tasks, task => task.due_text === null)],
  ];
  return `<table>${rows.map(([label, value]) => `<tr><th scope="row">${label}</th><td>${value}</td></tr>`).join('')}</table>`;
}

function signedIn(snapshot: Snapshot, query: URLSearchParams) {
  const outcome = outcomes.get(query.get('outcome') ?? '');
  const logins = query.get('logins');
  const expired = query.get('expired');
  const notes = [outcome ? `<p><strong>${outcome}</strong></p>` : ''];
  if (outcome && logins && /^\d{1,2}$/.test(logins)) notes.push(`<p>Login SIAKAD selama pekerjaan: ${logins}.</p>`);
  if (expired === '1') notes.push('<p>Sesi Moodle dibuat habis satu kali sebelum tugas pertama dibaca.</p>');
  if (expired === '0') notes.push('<p>Simulasi sesi habis tidak terpicu karena tidak ada tugas yang dibaca.</p>');
  return `<p><strong>Sesi Biruscraper aktif.</strong> Muat ulang halaman untuk memeriksa sesi.</p>
  ${notes.join('\n  ')}
  ${summary(snapshot)}
  <p>Sinkronisasi menggunakan kredensial terenkripsi milik sesi ini dan dapat berjalan hingga dua menit.</p>
  ${button('sync', 'Jalankan sinkronisasi')}
  ${button('sync_expired', 'Uji sesi Moodle habis')}
  ${button('disconnect', 'Putuskan koneksi')}
  ${button('logout', 'Keluar')}`;
}

// Counts SIAKAD logins during a job. With expiry on, the first Moodle assignment read
// receives a Moodle login page, as when the campus session ends mid-job.
function watchCampus(campus: typeof fetch, expire: boolean) {
  const info = { expired: false, logins: 0 };
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.href === SIAKAD + '/login') info.logins++;
    if (expire && !info.expired && url.origin === MOODLE && url.pathname === '/mod/assign/view.php') {
      info.expired = true;
      return new Response('<body id="page-login-index"><form id="login"><input name="username"></form></body>');
    }
    return campus(input, init);
  };
  return { info, transport };
}

export function campusLoginPreview(env: NodeJS.ProcessEnv, memberFetch = member.fetch, database: typeof fetch = fetch,
  campus: typeof fetch = fetch) {
  return async (request: Request) => {
    if (env.VERCEL_ENV !== 'preview' || env.BIRUS_CAMPUS_LOGIN_ENABLED !== '1') {
      return new Response(null, { status: 404, headers: probeHeaders });
    }
    if (request.method !== 'GET' && request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { ...probeHeaders, Allow: 'GET, POST' } });
    }
    const url = new URL(request.url);
    const headers = new Headers({ 'Content-Type': 'application/json', Origin: url.origin });
    const cookie = request.headers.get('Cookie');
    if (cookie) headers.set('Cookie', cookie);
    const memberRequest = (input?: object) => memberFetch(new Request(new URL('/api/member', url), {
      method: input ? 'POST' : 'GET', headers, body: input ? JSON.stringify(input) : undefined,
    }));
    const back = (query: Record<string, string> = {}, session?: string | null) => {
      const location = Object.keys(query).length ? `${path}?${new URLSearchParams(query)}` : path;
      return new Response(null, { status: 303, headers: { ...probeHeaders, Location: location,
        ...(session ? { 'Set-Cookie': session } : {}) } });
    };

    if (request.method === 'GET') {
      const state = await memberRequest();
      if (state.status === 200) return page(signedIn(await state.json() as Snapshot, url.searchParams));
      if (state.status === 401) return page(form);
      return page('<p>Pemeriksaan sesi belum tersedia. Coba lagi nanti.</p>', 503);
    }
    if (request.headers.get('Origin') !== url.origin) return page('<p>Alamat asal permintaan tidak cocok.</p>', 403);
    if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/x-www-form-urlencoded') {
      return page('<p>Format formulir tidak didukung.</p>', 415);
    }
    const text = await request.text();
    if (text.length > 4096) return page('<p>Ukuran formulir melebihi batas.</p>', 413);
    const values = new URLSearchParams(text);
    const action = values.get('action');

    if (action === 'logout') {
      const result = await memberRequest({ action });
      const session = result.headers.get('Set-Cookie');
      if (result.ok && session) return back({}, session);
      return page('<p>Sesi belum dapat ditutup. Muat ulang halaman untuk memeriksa statusnya.</p>', 503);
    }
    if (action === 'disconnect') {
      const result = await memberRequest({ action });
      if (result.ok) return back({ outcome: 'disconnected' });
      return page('<p>Koneksi belum dapat diputus. Muat ulang halaman untuk memeriksa statusnya.</p>', 503);
    }
    if (action === 'sync' || action === 'sync_expired') {
      const hash = sessionHash(request);
      if (!hash) return back();
      if (env.BIRUS_M3_ENABLED !== '1') return back({ outcome: 'unavailable' });
      const queued = await memberRequest({ action: 'refresh' });
      if (queued.status === 401) return back();
      if (queued.status === 409) return back({ outcome: 'not_connected' });
      if (queued.status !== 202) return back({ outcome: 'unavailable' });
      const simulation = watchCampus(campus, action === 'sync_expired');
      let outcome: SyncOutcome | 'busy' | 'unavailable';
      try {
        const store = supabaseStore(env, database);
        const job = await store.rpc<Claim | null>('session_claim', { p_session_hash: hash });
        outcome = job ? await runClaim(env, store, job, simulation.transport) : 'busy';
      } catch {
        outcome = 'unavailable';
      }
      const query: Record<string, string> = { outcome, logins: String(simulation.info.logins) };
      if (action === 'sync_expired' && outcome !== 'busy' && outcome !== 'unavailable') query.expired = simulation.info.expired ? '1' : '0';
      return back(query);
    }
    if (action !== null) return page('<p>Aksi formulir tidak didukung.</p>', 400);

    const autoSync = values.get('autoSync');
    if (autoSync !== null && autoSync !== 'on') return page('<p>Pilihan persetujuan tidak dikenali.</p>' + form, 400);
    const result = await memberRequest({
      action: 'login', nim: values.get('nim'), password: values.get('password'), autoSync: autoSync === 'on',
    });
    const session = result.headers.get('Set-Cookie');
    if (result.ok && session) return back({}, session);
    return page(`<p>${loginErrors.get(result.status) ?? 'Layanan login Preview belum tersedia. Coba lagi nanti.'}</p>${form}`);
  };
}

export default { fetch: campusLoginPreview(process.env) };
