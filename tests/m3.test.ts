import assert from 'node:assert/strict';
import test from 'node:test';
import { memberApi } from '../api/member.ts';
import { workerApi } from '../api/sync-worker.ts';
import { POST as scheduleDispatch, runScheduledSync } from '../api/scheduled-sync.ts';
import { ATTENDANCE_DATA_PATH, GRADES_DATA_PATH, MOODLE, SIAKAD, SPADA } from '../src/campus.ts';
import { attendancePath, krsPath } from '../src/academics.ts';
import { gradesPath } from '../src/grades.ts';
import { credentialVault } from '../src/m3/credentials.ts';
import { createWebSession, sessionHash } from '../src/m3/session.ts';

const owner = '00000000-0000-4000-a000-000000000001';
const other = '00000000-0000-4000-a000-000000000002';
const env = { BIRUS_M3_ENABLED: '1', BIRUS_CAMPUS_LOGIN_ENABLED: '1', SUPABASE_URL: 'https://project.example.test',
  SUPABASE_SECRET_KEY: 'sb_secret_test', BIRUS_CREDENTIAL_KEY: Buffer.alloc(32, 7).toString('base64url'),
  BIRUS_WORKER_SECRET: 'synthetic-worker-secret-do-not-use' };
const vault = credentialVault(env.BIRUS_CREDENTIAL_KEY);
const credentials = { nim: '900123', password: 'synthetic-password' };
const dashboard = 'https://birus.example.test';
const request = (data?: object, token?: string, cookie?: string, origin = dashboard) => new Request(dashboard + '/api/member', {
  method: data ? 'POST' : 'GET', body: data ? JSON.stringify(data) : undefined,
  headers: { Origin: origin, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(cookie ? { Cookie: cookie } : {}) },
});

const scheduleMenu = '/mahasiswa/jadwal/index/gm/akademik';
function serveCampus(options: { expiry?: boolean; rejectRefresh?: boolean; networkLoss?: boolean; secondCourse?: boolean;
  schedule?: boolean } = {}) {
  const info = { logins: 0, details: 0, courses: [] as string[], opened: false };
  const fetchCampus: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.href === SIAKAD + '/') {
      info.logins++;
      info.opened = false;
      assert.equal(new Headers(init?.headers).get('Cookie'), null);
      return new Response('<form id="form_login" action="/login" method="post"><input name="username"><input name="password"></form>');
    }
    if (url.href === SIAKAD + '/login') {
      assert.equal((init?.body as URLSearchParams).get('password'), credentials.password);
      return Response.json({ output: info.logins === 2 && options.rejectRefresh ? 'denied' : 'ok' });
    }
    if (url.href === SIAKAD + '/beranda') {
      return new Response(`<span class="username-hide-on-mobile">${credentials.nim}</span><a class="ajaxify" href="/lms">LMS</a>`
        + (options.schedule ? `<a class="ajaxify" href="${scheduleMenu}">Jadwal Perkuliahan</a>
          <a class="ajaxify" href="${attendancePath}">Presensi</a><a class="ajaxify" href="${krsPath}">Kartu Rencana Studi (KRS)</a>
          <a class="ajaxify" href="${gradesPath}">Nilai Mahasiswa</a>` : ''));
    }
    if (url.href === SIAKAD + attendancePath + '/first_load/yes') return new Response('<select id="idThnSem">'
      + '<option value="20262">2026/2027 Genap</option><option value="20252">2025/2026 Genap</option>'
      + '<option value="20253">2025/2026 Antara</option><option value="20261">2026/2027 Ganjil</option></select>');
    if (url.href === SIAKAD + ATTENDANCE_DATA_PATH) {
      const headers = new Headers(init?.headers);
      assert.equal(headers.get('Origin'), SIAKAD);
      assert.equal(headers.get('X-Requested-With'), 'XMLHttpRequest');
      assert.equal(init?.method, 'POST');
      // Every regular term up to the active one; later and short (antara) terms are never read.
      assert.ok(['idThnSem=20261', 'idThnSem=20252'].includes(String(init?.body)));
      return new Response('<table><thead><tr><th>NO</th><th>MATA KULIAH</th><th>PERTEMUAN</th><th>TANGGAL</th>'
        + '<th>ALPHA</th><th>IJIN</th><th>SAKIT</th></tr></thead><tbody><tr><td colspan="7">Tidak ada data</td></tr></tbody></table>');
    }
    if (url.href === SIAKAD + gradesPath + '/first_load/yes') return new Response('<select id="idThnSem">'
      + '<option value="20261">2026/2027 Ganjil</option><option value="20252">2025/2026 Genap</option></select>');
    if (url.href === SIAKAD + GRADES_DATA_PATH) {
      assert.equal(new Headers(init?.headers).get('X-Requested-With'), 'XMLHttpRequest');
      assert.equal(init?.method, 'POST');
      const rows = String(init?.body) === 'idThnSem=20252'
        ? '<tr><td>1</td><td>MK01</td><td>Jaringan Komputer</td><td>3</td><td>6</td><td>B+</td></tr>' : '';
      return new Response('<table><thead><tr><th>NO</th><th>KODE MK</th><th>NAMA MATA KULIAH</th><th>SKS</th>'
        + `<th>JAM</th><th>NILAI</th></tr></thead><tbody>${rows}</tbody></table>`);
    }
    if (url.href === SIAKAD + krsPath + '/first_load/yes') {
      return new Response('Cetak KRS dapat dilakukan mulai tanggal 10-08-2026 sampai dengan tanggal 14-09-2026');
    }
    if (url.href === SIAKAD + scheduleMenu + '/first_load/yes') {
      assert.equal(new Headers(init?.headers).get('X-Requested-With'), 'XMLHttpRequest');
      return new Response('<h3>Tahun Akademik : 2026/2027 Ganjil</h3><h3>Kelas : UJI-1</h3><table id="mytable">'
        + '<thead><tr><th>HARI</th><th>JAM</th><th>KODE MK</th><th>MATA KULIAH</th></tr></thead>'
        + '<tbody><tr><td>Senin</td><td>09:00 - 11:00</td><td>MK01</td><td>Jaringan Komputer</td></tr></tbody></table>');
    }
    if (url.href === SIAKAD + '/lms/first_load/yes') return new Response(`<a href="${SPADA}/spada/">Connect to LMS Polinema</a>`);
    const card = (id: string) => `<div><div class="gallery_grid_item"><a href="${MOODLE}/course/view.php?id=${id}">LMS</a><span class="gallery_image_title">Kelas ${id}</span></div></div>`;
    if (url.href === SPADA + '/spada/') return new Response(`<div id="galleryGrid">${card('10')}${options.secondCourse ? card('11') : ''}</div>`);
    if (url.origin === MOODLE && url.pathname === '/course/view.php') {
      const id = url.searchParams.get('id')!;
      info.courses.push(id);
      info.opened = true;
      if (id === '11' && options.networkLoss) throw new TypeError('Sensitive upstream info');
      const content = id === '10' ? '<a href="/mod/assign/view.php?id=42">Tugas contoh</a>' : '';
      return new Response(`<body id="page-course-view-topics" class="course-${id}"><main id="region-main"><div class="course-content"><div class="section" id="section-0">${content}</div></div></main></body>`);
    }
    if (url.origin === MOODLE && url.pathname === '/mod/assign/view.php') {
      info.details++;
      if (options.expiry && info.logins === 1) return new Response('<body id="page-login-index"><form id="login"><input name="username"></form></body>');
      // A fresh Moodle session is sent through enrolment to the course page until that course has been opened.
      if (!info.opened) return new Response(null, { status: 303, headers: { Location: `${MOODLE}/course/view.php?id=10` } });
      return new Response('<body class="course-10"><main id="region-main"><h2>Tugas contoh</h2><div class="submissionsummarytable"><table><tr><th>Submission status</th><td>Submitted for grading</td></tr></table></div></main></body>');
    }
    return new Response(null, { status: 404 });
  };
  return { info, fetchCampus };
}

test('brankas mengacak ciphertext, mengikatnya pada pemilik, dan memisahkan sidik identitas', () => {
  const sealed = vault.seal(owner, credentials);
  assert.notEqual(sealed, vault.seal(owner, credentials));
  assert.deepEqual(vault.open(owner, sealed), credentials);
  assert.throws(() => vault.open(other, sealed));
  assert.throws(() => vault.open(owner, sealed.replace(/^v1\./, 'v2.')));
  assert.match(vault.fingerprint(credentials.nim), /^[a-f0-9]{64}$/);
  assert.doesNotMatch(sealed, /900123|synthetic-password/);
});

test('endpoint M3 baru tersedia setelah diaktifkan pada lingkungan server', async () => {
  assert.equal((await memberApi({})(request())).status, 404);
  assert.equal((await workerApi({})(request({}))).status, 404);
});

test('NIM dan kata sandi membuka sesi web; izin penyimpanan dan identitas diuji terpisah', async () => {
  const writes: { name: string; body: Record<string, string | null> }[] = [];
  const sessions = new Map<string, string>();
  const mockDatabase: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    assert.equal(init?.redirect, 'error');
    assert.equal(headers.get('apikey'), env.SUPABASE_SECRET_KEY);
    assert.equal(headers.get('Authorization'), null);
    const name = url.pathname.split('/').at(-1)!;
    const body = JSON.parse(String(init?.body));
    writes.push({ name, body });
    const member = sessions.get(body.p_session_hash);
    switch (name) {
      case 'birus_allow_campus_attempt': return Response.json(true);
      case 'birus_campus_owner': return Response.json(owner);
      case 'birus_open_web_session':
        sessions.set(body.p_session_hash, body.p_user);
        return Response.json(true);
      case 'birus_session_snapshot': return Response.json(member ? { assignments: [{ id: '42' }] } : null);
      case 'birus_session_member': return Response.json(member && body.p_campus_key === vault.fingerprint(credentials.nim)
        ? { userId: member, version: other } : null);
      case 'birus_session_link': return Response.json(member === body.p_user && body.p_version === other);
      case 'birus_session_refresh': return Response.json(member ? { jobId: 'job-synthetic' } : null);
      case 'birus_session_disconnect': return Response.json(Boolean(member));
      case 'birus_end_web_session':
        sessions.delete(body.p_session_hash);
        return new Response(null, { status: 204 });
      default: throw new Error(`Unexpected test RPC ${name}`);
    }
  };
  const { info, fetchCampus } = serveCampus();
  const api = memberApi(env, mockDatabase, fetchCampus);
  assert.equal((await api(request(undefined, 'supabase-session'))).status, 401);
  assert.equal((await api(request({ action: 'login', ...credentials }, undefined, undefined, 'https://other.test'))).status, 403);
  assert.equal((await api(request({ action: 'disconnect', user_id: other }))).status, 400);
  assert.equal(writes.length, 0);
  const signedIn = await api(request({ action: 'login', ...credentials }));
  assert.equal(signedIn.status, 200);
  assert.deepEqual(await signedIn.json(), { status: 'signed_in' });
  assert.equal(info.logins, 1);
  const header = signedIn.headers.get('Set-Cookie')!;
  assert.match(header, /^__Host-birus_session=[A-Za-z0-9_-]{43}; Max-Age=604800; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
  const cookie = header.split(';')[0];
  assert.deepEqual(writes.map(write => write.name), ['birus_allow_campus_attempt', 'birus_campus_owner', 'birus_open_web_session']);
  assert.equal(writes[2].body.p_sealed, null);
  assert.equal(writes[2].body.p_session_hash, sessionHash(request(undefined, undefined, cookie)));
  assert.doesNotMatch(JSON.stringify(writes), new RegExp(cookie.split('=')[1]));
  assert.deepEqual(await (await api(request(undefined, undefined, cookie))).json(), { assignments: [{ id: '42' }] });
  assert.equal((await api(request({ action: 'link', ...credentials, nim: '900456' }, undefined, cookie))).status, 403);
  assert.equal(info.logins, 1);
  assert.equal((await api(request({ action: 'link', ...credentials }, undefined, cookie))).status, 202);
  assert.deepEqual(vault.open(owner, writes.find(write => write.name === 'birus_session_link')!.body.p_sealed!), credentials);
  const auto = await api(request({ action: 'login', ...credentials, autoSync: true }));
  assert.equal(auto.status, 200);
  assert.deepEqual(await auto.json(), { status: 'queued' });
  assert.deepEqual(vault.open(owner, writes.at(-1)!.body.p_sealed!), credentials);
  assert.equal((await api(request({ action: 'refresh' }, undefined, cookie))).status, 202);
  assert.equal((await api(request({ action: 'disconnect' }, undefined, cookie))).status, 204);
  const loggedOut = await api(request({ action: 'logout' }, undefined, cookie));
  assert.equal(loggedOut.status, 204);
  assert.match(loggedOut.headers.get('Set-Cookie') ?? '', /Max-Age=0/);
  assert.equal((await api(request(undefined, undefined, cookie))).status, 401);
  assert.equal((await api(request(undefined, undefined, auto.headers.get('Set-Cookie')!.split(';')[0]))).status, 200);
  assert.doesNotMatch(JSON.stringify(writes), /synthetic-password|900123/);
});

test('login yang ditolak atau dibatasi tidak membuat pemilik dan sesi web', async () => {
  const calls: string[] = [];
  let allowed = false;
  const database: typeof fetch = async input => {
    calls.push(new URL(String(input)).pathname);
    return Response.json(allowed);
  };
  const upstream = serveCampus({ rejectRefresh: true });
  const campus: typeof fetch = (url, init) => String(url) === SIAKAD + '/login'
    ? Promise.resolve(Response.json({ output: 'denied' })) : upstream.fetchCampus(url, init);
  const api = memberApi(env, database, campus);
  assert.equal((await api(request({ action: 'login', ...credentials }))).status, 429);
  assert.equal(upstream.info.logins, 0);
  allowed = true;
  const rejected = await api(request({ action: 'login', ...credentials }));
  assert.equal(rejected.status, 401);
  assert.equal(rejected.headers.get('Set-Cookie'), null);
  assert.equal(upstream.info.logins, 1);
  assert.deepEqual(calls, ['/rest/v1/rpc/birus_allow_campus_attempt', '/rest/v1/rpc/birus_allow_campus_attempt']);
});

function testWorker(options: Parameters<typeof serveCampus>[0], completed: string[] = [], academicStatus = 200) {
  const campus = serveCampus(options);
  const saved: Record<string, unknown>[] = [];
  const schedules: unknown[] = [];
  const academics: unknown[] = [];
  const finished: string[] = [];
  const mockDatabase: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const args = JSON.parse(String(init?.body));
    if (url.pathname.endsWith('/birus_claim')) return Response.json({ user_id: owner, token: other,
      sealed: vault.seal(owner, credentials), completed_courses: completed });
    assert.equal(args.p_user, owner);
    assert.equal(args.p_token, other);
    if (url.pathname.endsWith('/birus_save_course')) saved.push(args.p_course);
    if (url.pathname.endsWith('/birus_save_schedule')) schedules.push(args.p_schedule);
    if (url.pathname.endsWith('/birus_save_academics')) {
      academics.push({ attendance: args.p_attendance, krs: args.p_krs, grades: args.p_grades });
      if (academicStatus !== 200) return new Response(null, { status: academicStatus });
    }
    if (url.pathname.endsWith('/birus_finish')) finished.push(args.p_state);
    return Response.json(true);
  };
  const worker = workerApi(env, mockDatabase, campus.fetchCampus);
  const run = () => worker(request({}, env.BIRUS_WORKER_SECRET));
  return { ...campus, worker, run, saved, schedules, academics, finished };
}

test('pekerja membaca jadwal dengan sesi SIAKAD yang sama dan tetap menyimpan tugas', async () => {
  const flow = testWorker({ schedule: true });
  assert.deepEqual(await (await flow.run()).json(), { status: 'complete' });
  assert.equal(flow.info.logins, 1);
  assert.deepEqual(flow.schedules, [{ term: '2026/2027 Ganjil', class_name: 'UJI-1', meetings: [
    { weekday: 1, starts_at: '09:00', ends_at: '11:00', code: 'MK01', title: 'Jaringan Komputer',
      lecturer: null, room: null, link: null },
  ] }]);
  assert.deepEqual(flow.academics, [{ attendance: { term: '2026/2027 Ganjil', courses: [],
    terms: [{ term: '2025/2026 Genap', courses: [] }, { term: '2026/2027 Ganjil', courses: [] }] },
    krs: { term: '2026/2027 Ganjil', print_starts_on: '2026-08-10', print_ends_on: '2026-09-14' },
    // Terms are stored oldest first; the current term has no published grades yet.
    grades: { official_ipk: null, terms: [
      { term: '2025/2026 Genap', official_ips: null,
        courses: [{ code: 'MK01', title: 'Jaringan Komputer', credits: 3, letter: 'B+', points: null }] },
      { term: '2026/2027 Ganjil', official_ips: null, courses: [] },
    ] } }]);
  assert.equal(flow.saved[0].key, 'moodle:10');
});

test('RPC akademik yang belum terpasang tidak menghentikan pembacaan dan penyimpanan tugas', async () => {
  const flow = testWorker({ schedule: true }, [], 404);
  assert.deepEqual(await (await flow.run()).json(), { status: 'partial' });
  assert.equal(flow.saved[0].key, 'moodle:10');
});

test('pekerja membuat satu sesi baru ketika Moodle mengembalikan login dan melanjutkan tugas yang tertunda', async () => {
  const flow = testWorker({ expiry: true });
  assert.equal((await flow.worker(request({}))).status, 401);
  assert.equal(flow.info.logins, 0);
  assert.deepEqual(await (await flow.run()).json(), { status: 'complete' });
  assert.equal(flow.info.logins, 2);
  assert.equal(flow.info.details, 2);
  assert.equal(flow.saved[0].key, 'moodle:10');
  assert.deepEqual(flow.finished, ['complete']);
});

test('pekerja meminta koneksi ulang ketika SIAKAD menolak login ulang', async () => {
  const flow = testWorker({ expiry: true, rejectRefresh: true });
  assert.deepEqual(await (await flow.run()).json(), { status: 'reconnect' });
  assert.equal(flow.info.logins, 2);
  assert.deepEqual(flow.saved, []);
  assert.deepEqual(flow.finished, ['reconnect']);
});

test('pekerja menyimpan hasil pertama saat jaringan putus dan melewati kelas dari checkpoint pada percobaan berikutnya', async () => {
  const failed = testWorker({ networkLoss: true, secondCourse: true });
  assert.deepEqual(await (await failed.run()).json(), { status: 'partial' });
  assert.deepEqual(failed.saved.map(course => course.state), ['complete', 'failed']);
  assert.doesNotMatch(JSON.stringify(failed.saved), /Sensitive upstream info/);
  const resumed = testWorker({ secondCourse: true }, ['moodle:10']);
  assert.deepEqual(await (await resumed.run()).json(), { status: 'complete' });
  assert.deepEqual(resumed.info.courses, ['11']);
  assert.equal(resumed.info.details, 0);
});

test('jadwal yang belum diaktifkan tidak mengambil pekerjaan dan permintaan biasa ditolak SDK', async () => {
  const unexpected: typeof fetch = async () => { throw new Error('Unexpected outbound request'); };
  assert.deepEqual(await runScheduledSync(env, unexpected, unexpected), { enabled: false, outcomes: [], claimFailed: false });
  assert.equal((await scheduleDispatch(request({}))).status, 400);
});

test('jadwal memproses paling banyak dua akun dan menyimpan hasil sesuai pemilik lease', async () => {
  const campus = serveCampus();
  const owners = [owner, other];
  const tokens = ['lease-a', 'lease-b'];
  const stored = new Map<string, string>();
  let claims = 0;
  const database: typeof fetch = async (input, init) => {
    const rpc = new URL(String(input)).pathname.split('/').at(-1);
    const args = JSON.parse(String(init?.body));
    if (rpc === 'birus_claim') {
      const user = owners[claims];
      return Response.json({ user_id: user, token: tokens[claims++], sealed: vault.seal(user, credentials), completed_courses: [] });
    }
    assert.equal(args.p_token, tokens[owners.indexOf(args.p_user)]);
    if (rpc === 'birus_finish') stored.set(args.p_user, args.p_state);
    return Response.json(true);
  };

  const result = await runScheduledSync({ ...env, BIRUS_M5_ENABLED: '1' }, database, campus.fetchCampus);
  assert.deepEqual(result, { enabled: true, outcomes: ['complete', 'complete'], claimFailed: false });
  assert.equal(claims, 2);
  assert.equal(campus.info.logins, 2);
  assert.deepEqual(stored, new Map([[owner, 'complete'], [other, 'complete']]));
});

test('jadwal menyelesaikan pekerjaan pertama ketika claim berikutnya gagal', async () => {
  const campus = serveCampus();
  let claims = 0;
  const database: typeof fetch = async input => {
    if (!new URL(String(input)).pathname.endsWith('/birus_claim')) return Response.json(true);
    if (claims++) return new Response(null, { status: 503 });
    return Response.json({ user_id: owner, token: other, sealed: vault.seal(owner, credentials), completed_courses: [] });
  };

  const result = await runScheduledSync({ ...env, BIRUS_M5_ENABLED: '1' }, database, campus.fetchCampus);
  assert.deepEqual(result, { enabled: true, outcomes: ['complete'], claimFailed: true });
});

test('tanda selesai memakai sesi pemilik dan menolak masukan yang tidak sah', async () => {
  const calls: { name: string; body: object }[] = [];
  let saved = true;
  const api = memberApi(env, async (input, init) => {
    calls.push({ name: new URL(String(input)).pathname.split('/').at(-1)!, body: JSON.parse(String(init?.body)) });
    return Response.json(saved);
  });
  const session = createWebSession();
  const cookie = session.cookie.split(';')[0];
  assert.equal((await api(request({ action: 'mark', id: '42', done: true }))).status, 401);
  for (const input of [{ id: '42' }, { id: 42, done: true }, { id: '0', done: true }, { id: '42', done: 'ya' }, { id: '42', done: true, user: 'x' }]) {
    assert.equal((await api(request({ action: 'mark', ...input }, undefined, cookie))).status, 400);
  }
  assert.deepEqual(calls, []);
  assert.equal((await api(request({ action: 'mark', id: '42', done: true }, undefined, cookie))).status, 204);
  assert.deepEqual(calls, [{ name: 'birus_task_mark', body: { p_session_hash: session.hash, p_assignment_id: '42', p_done: true } }]);
  saved = false;
  assert.equal((await api(request({ action: 'mark', id: '42', done: false }, undefined, cookie))).status, 409);
});
