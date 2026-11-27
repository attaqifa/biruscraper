import assert from 'node:assert/strict';
import test from 'node:test';
import { campusUrl, MOODLE, SIAKAD, SPADA } from '../src/campus.ts';
import { readAssignment, runOnce, settings } from '../src/m1.ts';
import handler from '../api/m1.ts';
import browserProbe from '../api/m1-browser.ts';

const config = { nim: '999000', password: 'dummy', course: 'Kelas Contoh', id: '42', status: 'Submitted for grading', due: 'Friday, 4 December 2026, 10:00 AM' };
const assignment = MOODLE + '/mod/assign/view.php?id=42';
function summary(status: string, due: string | null) {
  const deadline = due === null ? '' : '<tr><th>Due date</th><td>' + due + '</td></tr>';
  return '<main id="region-main"><section class="submissionsummarytable"><table><tr><th>Submission status</th><td>' +
    status + '</td></tr>' + deadline + '</table></section></main>';
}

test('dua sesi terpisah membaca tugas lewat kelas akun sendiri', async () => {
  let attempts = 0;
  const http: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    if (url.href === SIAKAD + '/') {
      attempts++;
      assert.equal(headers.get('cookie'), null);
      return new Response('<form id="form_login" action="/login" method="post"><input name="username"><input name="password"></form>');
    }
    if (url.href === SIAKAD + '/login') {
      assert.equal(init?.method, 'POST');
      assert.equal((init.body as URLSearchParams).get('password'), config.password);
      return new Response('{"output":"ok"}', { headers: { 'Set-Cookie': 'campus=valid; Path=/; Secure' } });
    }
    if (url.origin === SIAKAD) {
      assert.equal(headers.get('cookie'), 'campus=valid');
      if (url.pathname === '/beranda') return new Response('<span class="username-hide-on-mobile">999000 - Siswa</span><a class="ajaxify" href="/kelas">LMS</a>');
      assert.equal(url.pathname, '/kelas/first_load/yes');
      assert.equal(headers.get('X-Requested-With'), 'XMLHttpRequest');
      return new Response('<a href="http://slc.polinema.ac.id/spada/link">Connect to LMS Polinema</a>');
    }
    assert.equal(init?.method, 'GET');
    assert.ok(!headers.get('cookie')?.includes('campus='));
    if (url.origin === SPADA) {
      if (!headers.get('cookie')) return new Response('<script>window.location=String(window.location);</script>', { headers: { 'Set-Cookie': 'spada=valid; Path=/; Secure' } });
      return new Response('<div id="galleryGrid"><div><a href="' + MOODLE + '/course/view.php?id=8"></a>Kelas Contoh</div></div>');
    }
    if (url.pathname === '/course/view.php') return new Response('<main id="region-main"><a href="' + assignment + '">Tugas</a></main>');
    assert.equal(url.href, assignment);
    return new Response(summary(config.status, config.due));
  };
  for (let i = 0; i < 2; i++) assert.equal((await runOnce(config, http)).ok, true);
  assert.equal(attempts, 2);
});

test('halaman login HTTP 200 dan aktivitas berbeda gagal, tenggat kosong dibedakan', () => {
  const url = new URL(assignment);
  assert.throws(() => readAssignment({ url, body: '<form>Login</form>' }, '42'));
  assert.throws(() => readAssignment({ url, body: summary(config.status, config.due) }, '41'));
  assert.deepEqual(readAssignment({ url, body: summary('No attempt', null) }, '42'), { status: 'No attempt', due: null });
  assert.throws(() => readAssignment({ url, body: summary('No attempt', '') }, '42'));
});

test('identitas yang salah langsung menghentikan navigasi sebelum menu LMS', async () => {
  const pages = ['<form id="form_login" action="/login" method="post"><input name="username"><input name="password"></form>',
    '{"output":"ok"}', '<span class="username-hide-on-mobile">1999000</span>'];
  const result = await runOnce(config, async () => new Response(pages.shift()));
  assert.equal(result.ok, false);
  assert.equal(result.stage, 'identitas SIAKAD');
  assert.equal(pages.length, 0);
});

test('pesan dari koneksi dan alamat asing tidak diteruskan', async () => {
  assert.throws(() => campusUrl('https://example.org/', SIAKAD));
  assert.throws(() => campusUrl('http://siakad.polinema.ac.id/login', SIAKAD));
  const result = await runOnce(config, async () => { throw new Error('sensitive upstream message'); });
  assert.doesNotMatch(JSON.stringify(result), /sensitive upstream message/);
  assert.throws(() => settings({}), /M1_NIM/);
});

test('fungsi Preview menolak akses tanpa otorisasi dan semua akses di Production', async t => {
  const vars = ['VERCEL_ENV', 'M1_RUN_SECRET', 'M1_PASSWORD'] as const;
  const saved = vars.map(key => process.env[key]);
  t.after(() => vars.forEach((key, i) => {
    if (saved[i] === undefined) delete process.env[key]; else process.env[key] = saved[i];
  }));
  process.env.M1_RUN_SECRET = 'x'.repeat(32);
  process.env.VERCEL_ENV = 'preview';
  delete process.env.M1_PASSWORD;
  const request = (method: string, token = '') => new Request('https://example.test/api/m1', { method, headers: { Authorization: token } });
  const token = 'Bearer ' + process.env.M1_RUN_SECRET;
  assert.equal((await handler.fetch(request('POST'))).status, 401);
  assert.equal((await handler.fetch(request('GET', token))).status, 405);
  assert.equal((await handler.fetch(request('POST', token))).status, 503);
  process.env.VERCEL_ENV = 'production';
  assert.equal((await handler.fetch(request('POST', token))).status, 404);
});

test('formulir uji hanya tersedia pada Preview yang diaktifkan dan menolak POST dari origin lain', async t => {
  const env = process.env.VERCEL_ENV;
  const probe = process.env.M1_BROWSER_PROBE;
  t.after(() => {
    if (env === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = env;
    if (probe === undefined) delete process.env.M1_BROWSER_PROBE; else process.env.M1_BROWSER_PROBE = probe;
  });
  const url = 'https://example.test/api/m1-browser';
  process.env.VERCEL_ENV = 'production';
  process.env.M1_BROWSER_PROBE = '1';
  assert.equal((await browserProbe.fetch(new Request(url))).status, 404);
  process.env.VERCEL_ENV = 'preview';
  delete process.env.M1_BROWSER_PROBE;
  assert.equal((await browserProbe.fetch(new Request(url))).status, 404);
  process.env.M1_BROWSER_PROBE = '1';
  const form = await browserProbe.fetch(new Request(url));
  assert.equal(form.status, 200);
  assert.match(form.headers.get('Cache-Control') ?? '', /no-store/);
  assert.equal(form.headers.get('Referrer-Policy'), 'same-origin');
  assert.match(await form.text(), /Jalankan uji/);
  for (const origin of ['https://other.test', 'null']) {
    const crossOrigin = new Request(url, { method: 'POST', headers: { Origin: origin } });
    assert.equal((await browserProbe.fetch(crossOrigin)).status, 403);
  }
  const sameOrigin = new Request(url, {
    method: 'POST',
    headers: { Origin: 'https://example.test' },
    body: new URLSearchParams({ nim: '0', password: ' ' }),
  });
  const result = await browserProbe.fetch(sameOrigin);
  assert.equal(result.status, 200);
  assert.match(await result.text(), /SIAKAD belum dihubungi/);
});
