import assert from 'node:assert/strict';
import test from 'node:test';
import { memberApi } from '../api/member.ts';
import { workerApi } from '../api/sync-worker.ts';
import hostedProbe from '../api/m3-browser.ts';
import { MOODLE, SIAKAD, SPADA } from '../src/campus.ts';
import { credentialVault } from '../src/m3/credentials.ts';

const owner = '00000000-0000-4000-a000-000000000001';
const other = '00000000-0000-4000-a000-000000000002';
const env = { BIRUS_M3_ENABLED: '1', SUPABASE_URL: 'https://project.example.test', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  SUPABASE_SECRET_KEY: 'sb_secret_test', BIRUS_CREDENTIAL_KEY: Buffer.alloc(32, 7).toString('base64url'),
  BIRUS_WORKER_SECRET: 'synthetic-worker-secret-do-not-use' };
const vault = credentialVault(env.BIRUS_CREDENTIAL_KEY);
const credentials = { nim: '900123', password: 'synthetic-password' };
const request = (data?: object, token = 'member-session') => new Request('https://birus.example.test/api/member', {
  method: data ? 'POST' : 'GET', body: data ? JSON.stringify(data) : undefined,
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
});

function serveCampus(options: { expiry?: boolean; rejectRefresh?: boolean; networkLoss?: boolean; secondCourse?: boolean } = {}) {
  const info = { logins: 0, details: 0, courses: [] as string[] };
  const fetchCampus: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.href === SIAKAD + '/') {
      info.logins++;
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
      if (id === '11' && options.networkLoss) throw new TypeError('Sensitive upstream info');
      const content = id === '10' ? '<a href="/mod/assign/view.php?id=42">Tugas contoh</a>' : '';
      return new Response(`<body id="page-course-view-topics" class="course-${id}"><main id="region-main"><div class="course-content"><div class="section" id="section-0">${content}</div></div></main></body>`);
    }
    if (url.origin === MOODLE && url.pathname === '/mod/assign/view.php') {
      info.details++;
      if (options.expiry && info.logins === 1) return new Response('<body id="page-login-index"><form id="login"><input name="username"></form></body>');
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

test('uji browser M3 memerlukan Preview yang diaktifkan dan Origin yang sama', async t => {
  const flags = ['VERCEL_ENV', 'BIRUS_M3_ENABLED', 'M3_BROWSER_PROBE'] as const;
  const previous = flags.map(key => process.env[key]);
  t.after(() => flags.forEach((key, index) => {
    if (previous[index] === undefined) delete process.env[key];
    else process.env[key] = previous[index];
  }));
  process.env.VERCEL_ENV = 'production';
  process.env.BIRUS_M3_ENABLED = '1';
  process.env.M3_BROWSER_PROBE = '1';
  const url = 'https://birus.example.test/api/m3-browser';
  assert.equal((await hostedProbe.fetch(new Request(url))).status, 404);
  process.env.VERCEL_ENV = 'preview';
  const form = await hostedProbe.fetch(new Request(url));
  assert.equal(form.status, 200);
  assert.equal(form.headers.get('Cache-Control'), 'private, no-store');
  for (const origin of ['null', 'https://other.test']) {
    assert.equal((await hostedProbe.fetch(new Request(url, { method: 'POST', headers: { Origin: origin } }))).status, 403);
  }
});

test('API anggota memakai pemilik dari Supabase Auth dan menyegel kredensial setelah verifikasi SIAKAD', async () => {
  const writes: { name: string; body: Record<string, string> }[] = [];
  const mockDatabase: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    assert.equal(init?.redirect, 'error');
    const token = headers.get('Authorization');
    if (url.pathname === '/auth/v1/user') {
      if (token === 'Bearer invalid') return new Response(null, { status: 401 });
      return Response.json({ id: token === 'Bearer invited-but-no-membership' ? other : owner,
        role: 'authenticated', email_confirmed_at: '2026-11-28' });
    }
    if (url.pathname === '/rest/v1/birus_accounts') {
      assert.equal(headers.get('apikey'), env.SUPABASE_PUBLISHABLE_KEY);
      return Response.json(token === 'Bearer invited-but-no-membership' ? [] : [{ version: other }]);
    }
    if (url.pathname.endsWith('/birus_snapshot')) {
      assert.equal(token, 'Bearer member-session');
      return Response.json({ assignments: [{ id: '42' }] });
    }
    assert.equal(headers.get('apikey'), env.SUPABASE_SECRET_KEY);
    assert.equal(token, null);
    writes.push({ name: url.pathname.split('/').at(-1)!, body: JSON.parse(String(init?.body)) });
    return Response.json(url.pathname.endsWith('/birus_request_sync') ? 'job-synthetic' : true);
  };
  const { info, fetchCampus } = serveCampus();
  const api = memberApi(env, mockDatabase, fetchCampus);
  assert.equal((await api(request(undefined, 'invalid'))).status, 401);
  assert.equal((await api(request(undefined, 'invited-but-no-membership'))).status, 403);
  assert.equal((await api(request({ action: 'disconnect', user_id: other }))).status, 400);
  assert.deepEqual(await (await api(request())).json(), { assignments: [{ id: '42' }] });
  assert.equal((await api(request({ action: 'link', ...credentials }))).status, 202);
  assert.equal(info.logins, 1);
  assert.equal((await api(request({ action: 'refresh' }))).status, 202);
  assert.equal((await api(request({ action: 'disconnect' }))).status, 204);
  assert.deepEqual(writes.map(write => write.name), ['birus_link', 'birus_request_sync', 'birus_disconnect']);
  assert.deepEqual(writes.map(write => write.body.p_user), [owner, owner, owner]);
  assert.deepEqual(vault.open(owner, writes[0].body.p_sealed), credentials);
  assert.equal(writes[0].body.p_campus_key, vault.fingerprint(credentials.nim));
  assert.doesNotMatch(JSON.stringify(writes), /synthetic-password|900123/);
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
