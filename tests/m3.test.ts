import assert from 'node:assert/strict';
import test from 'node:test';
import { memberApi } from '../api/member.ts';
import { workerApi } from '../api/sync-worker.ts';
import { POST as scheduleDispatch, runScheduledSync } from '../api/scheduled-sync.ts';
import { campusLoginPreview } from '../api/campus-login-preview.ts';
import { MOODLE, SIAKAD, SPADA } from '../src/campus.ts';
import { credentialVault } from '../src/m3/credentials.ts';
import { sessionHash } from '../src/m3/session.ts';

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

function serveCampus(options: { expiry?: boolean; rejectRefresh?: boolean; networkLoss?: boolean; secondCourse?: boolean } = {}) {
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
      return new Response(`<span class="username-hide-on-mobile">${credentials.nim}</span><a class="ajaxify" href="/lms">LMS</a>`);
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

test('formulir Preview membawa sesi saat dimuat ulang dan selalu menguji login tanpa menyimpan kata sandi', async () => {
  const path = '/api/campus-login-preview';
  const url = dashboard + path;
  const token = '__Host-birus_session=' + 'x'.repeat(43);
  const calls: string[] = [];
  let active = false;
  const memberFetch = async (incoming: Request) => {
    calls.push(incoming.method);
    assert.equal(new URL(incoming.url).pathname, '/api/member');
    const authenticated = incoming.headers.get('Cookie') === token && active;
    if (incoming.method === 'GET') return authenticated ? Response.json({ private: 'not in HTML' }) : new Response(null, { status: 401 });
    const input = await incoming.json();
    if (input.action === 'logout') {
      assert.equal(authenticated, true);
      active = false;
      return new Response(null, { status: 204, headers: { 'Set-Cookie': '__Host-birus_session=; Max-Age=0' } });
    }
    assert.deepEqual(input, { action: 'login', ...credentials, autoSync: false });
    active = true;
    return Response.json({ status: 'signed_in' }, { headers: { 'Set-Cookie': token + '; Secure; HttpOnly' } });
  };
  assert.equal((await campusLoginPreview({ ...env, VERCEL_ENV: 'production' }, memberFetch)(new Request(url))).status, 404);
  const probe = campusLoginPreview({ ...env, VERCEL_ENV: 'preview' }, memberFetch);
  const post = (payload: Record<string, string>, cookie = '', origin = dashboard) => new Request(url, {
    method: 'POST', headers: { Origin: origin, Cookie: cookie }, body: new URLSearchParams(payload),
  });
  assert.equal((await probe(post(credentials, '', 'https://other.test'))).status, 403);
  assert.deepEqual(calls, []);
  const open = await probe(new Request(url));
  assert.match(await open.text(), /Jalankan uji/);
  assert.equal((await probe(post({ ...credentials, autoSync: 'true' }))).status, 400);
  assert.deepEqual(calls, ['GET']);
  const login = await probe(post(credentials));
  assert.equal(login.status, 303);
  assert.equal(login.headers.get('Location'), path);
  assert.match(login.headers.get('Set-Cookie') ?? '', /HttpOnly/);
  const refresh = await probe(new Request(url, { headers: { Cookie: token } }));
  const html = await refresh.text();
  assert.match(html, /Sesi Biruscraper aktif/);
  assert.doesNotMatch(html, /private|synthetic-password/);
  const logout = await probe(post({ action: 'logout' }, token));
  assert.equal(logout.status, 303);
  assert.match(logout.headers.get('Set-Cookie') ?? '', /Max-Age=0/);
  assert.match(await (await probe(new Request(url, { headers: { Cookie: token } }))).text(), /Jalankan uji/);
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

function testWorker(options: Parameters<typeof serveCampus>[0], completed: string[] = []) {
  const campus = serveCampus(options);
  const saved: Record<string, unknown>[] = [];
  const finished: string[] = [];
  const mockDatabase: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const args = JSON.parse(String(init?.body));
    if (url.pathname.endsWith('/birus_claim')) return Response.json({ user_id: owner, token: other,
      sealed: vault.seal(owner, credentials), completed_courses: completed });
    assert.equal(args.p_user, owner);
    assert.equal(args.p_token, other);
    if (url.pathname.endsWith('/birus_save_course')) saved.push(args.p_course);
    if (url.pathname.endsWith('/birus_finish')) finished.push(args.p_state);
    return Response.json(true);
  };
  const worker = workerApi(env, mockDatabase, campus.fetchCampus);
  const run = () => worker(request({}, env.BIRUS_WORKER_SECRET));
  return { ...campus, worker, run, saved, finished };
}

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

test('Preview menjalankan pekerjaan milik sesi sendiri dan login ulang sekali saat sesi Moodle dibuat habis', async () => {
  const path = '/api/campus-login-preview';
  const url = dashboard + path;
  const cookie = '__Host-birus_session=' + 'y'.repeat(43);
  const hash = sessionHash(new Request(url, { headers: { Cookie: cookie } }));
  const logins: unknown[] = [];
  let connected = false;
  const memberFetch = async (incoming: Request) => {
    if (incoming.method === 'GET') return Response.json({ account: { connection: connected ? 'connected' : 'disconnected', sync: 'complete' },
      courses: [{ state: 'complete' }], assignments: [{ submission: 'submitted', due_text: null, title: 'rahasia-judul' }] });
    const input = await incoming.json();
    if (input.action === 'login') {
      logins.push(input.autoSync);
      connected = input.autoSync;
      return Response.json({ status: 'queued' }, { headers: { 'Set-Cookie': cookie + '; Secure; HttpOnly' } });
    }
    if (input.action === 'refresh') return connected ? Response.json({ jobId: 'job' }, { status: 202 }) : Response.json({}, { status: 409 });
    throw new Error('Unexpected member action ' + input.action);
  };
  const rpcs: string[] = [];
  const finished: string[] = [];
  const database: typeof fetch = async (input, init) => {
    const name = new URL(String(input)).pathname.split('/').at(-1)!;
    const args = JSON.parse(String(init?.body));
    rpcs.push(name);
    if (name === 'birus_session_claim') {
      assert.equal(args.p_session_hash, hash);
      return Response.json({ user_id: owner, token: other, sealed: vault.seal(owner, credentials), completed_courses: [] });
    }
    if (name === 'birus_finish') finished.push(args.p_state);
    return Response.json(true);
  };
  const campus = serveCampus();
  const probe = campusLoginPreview({ ...env, VERCEL_ENV: 'preview' }, memberFetch, database, campus.fetchCampus);
  const post = (payload: Record<string, string>) => new Request(url, {
    method: 'POST', headers: { Origin: dashboard, Cookie: cookie }, body: new URLSearchParams(payload),
  });
  assert.equal((await probe(post({ action: 'sync' }))).headers.get('Location'), path + '?outcome=not_connected');
  assert.equal(rpcs.length, 0);
  assert.equal((await probe(post({ ...credentials, autoSync: 'on' }))).status, 303);
  assert.deepEqual(logins, [true]);
  const synced = await probe(post({ action: 'sync_expired' }));
  assert.equal(synced.headers.get('Location'), path + '?outcome=complete&logins=2&expired=1');
  assert.equal(campus.info.logins, 2);
  assert.equal(campus.info.details, 1);
  assert.deepEqual(finished, ['complete']);
  assert.ok(!rpcs.includes('birus_claim'));
  const html = await (await probe(new Request(url + '?outcome=complete&logins=2&expired=1', { headers: { Cookie: cookie } }))).text();
  assert.match(html, /Sinkronisasi selesai/);
  assert.match(html, /Login SIAKAD selama pekerjaan: 2/);
  assert.match(html, /Sesi Moodle dibuat habis/);
  assert.doesNotMatch(html, /rahasia-judul|synthetic-password/);
});
