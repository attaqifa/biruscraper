import assert from 'node:assert/strict';
import test from 'node:test';
import browserProbe from '../api/m2-browser.ts';
import { MOODLE, SIAKAD, SPADA } from '../src/campus.ts';
import { scanSemester, summarizeSemester } from '../src/m2.ts';

const account = { nim: '999000', password: 'contoh' };
const card = (name: string, image: string) =>
  `<div><div class="gallery_grid_item">${image}<span class="gallery_image_title">${name}</span></div></div>`;
const classCard = (id: number) => card(`Kelas ${id}`, `<a href="${MOODLE}/course/view.php?id=${id}"><img></a>`);
const assignment = (id: number) => `<a href="/mod/assign/view.php?id=${id}">Tugas</a>`;
const moodleCourse = (id: number, content = '') => `<body id="page-course-view-topics" class="course-${id}">
  <main id="region-main"><div class="course-content"><li class="section" id="section-0">${content}</li></div></main></body>`;
const moodleDetail = (status: string, extra = '') => `<body class="course-10"><main id="region-main"><h2>Tugas contoh</h2>
  <div class="submissionsummarytable"><table><tr><th>Submission status</th><td>${status}</td></tr>
  <tr><th>Grading status</th><td>Not graded</td></tr>${extra}</table></div></main></body>`;

function mockCampus(gallery: string, coursePages: Record<string, string>, details: Record<string, string>, requests: string[] = []) {
  const transport: typeof fetch = async input => {
    const url = new URL(String(input));
    if (url.origin === SIAKAD && url.pathname === '/') {
      return new Response('<form id="form_login" action="/login" method="post"><input name="username"><input name="password"></form>');
    }
    if (url.href === SIAKAD + '/login') return new Response('{"output":"ok"}');
    if (url.href === SIAKAD + '/beranda') return new Response('<span class="username-hide-on-mobile">999000</span><a class="ajaxify" href="/lms">LMS</a>');
    if (url.href === SIAKAD + '/lms/first_load/yes') return new Response(`<a href="${SPADA}/spada/">Connect to LMS Polinema</a>`);
    if (url.href === SPADA + '/spada/') return new Response(gallery);
    const id = url.searchParams.get('id') ?? '';
    requests.push(url.pathname + ':' + id);
    if (url.pathname === '/course/view.php' && id in coursePages) return new Response(coursePages[id]);
    if (url.pathname === '/mod/assign/view.php' && id in details) return new Response(details[id]);
    return new Response(null, { status: 404 });
  };
  return transport;
}

test('M2 menghitung ID unik, mempertahankan status penilaian, dan membedakan kelas kosong dan belum tertaut', async () => {
  const gallery = `<div id="galleryGrid">${classCard(10)}${classCard(11)}${card('Lainnya', '<img class="bw">')}</div>`;
  const coursePages = { '10': moodleCourse(10, assignment(40) + assignment(40) + assignment(41) + assignment(42)), '11': moodleCourse(11) };
  const deadline = 'Friday, 4 December 2026, 10:00 AM';
  const details = { '40': moodleDetail('Submitted for grading', `<tr><th>Due date</th><td>${deadline}</td></tr>`),
    '41': moodleDetail('No attempt'), '42': moodleDetail('Draft (not submitted)') };
  const requests: string[] = [];
  const result = await scanSemester(account, mockCampus(gallery, coursePages, details, requests));
  assert.equal(result.state, 'complete');
  const [full, empty, unlinked] = result.courses;
  assert.equal(full.state, 'complete');
  assert.deepEqual(full.activityIds, ['40', '41', '42']);
  assert.equal(full.linkCount, 4);
  assert.equal(full.assignments[0].dueText, deadline);
  assert.equal(full.assignments[0].gradingText, 'Not graded');
  assert.equal(full.assignments[1].dueText, null);
  assert.deepEqual(full.assignments.map(task => task.submission), ['submitted', 'not_submitted', 'draft']);
  assert.equal(empty.state, 'complete');
  assert.deepEqual(empty.activityIds, []);
  assert.equal(unlinked.state, 'unlinked');
  assert.equal(requests.filter(request => request.endsWith(':40')).length, 1);
  const summary = summarizeSemester(result);
  assert.equal(summary.state, 'complete');
  assert.equal(summary.tasks.noDue, 2);
  assert.doesNotMatch(JSON.stringify(summary), /Tugas contoh|Kelas 10|999000/);
});

test('M2 mempertahankan detail yang berhasil saat detail lain atau kelas mengembalikan login HTTP 200', async () => {
  const login = '<main id="region-main"><form>Login</form></main>';
  const gallery = `<div id="galleryGrid">${classCard(10)}${classCard(11)}${classCard(12)}</div>`;
  const pages = { '10': moodleCourse(10, assignment(40) + assignment(41) + assignment(42)),
    '11': login, '12': moodleCourse(12, '<a href="?id=12&amp;section=2">Bagian 2</a>') };
  const result = await scanSemester(account, mockCampus(gallery, pages, { '40': login, '41': moodleDetail('No attempt'), '42': moodleDetail('Status baru') }));
  assert.equal(result.state, 'partial');
  const [one, two, separateSections] = result.courses;
  assert.equal(one.state, 'partial');
  assert.deepEqual(one.failures.map(task => task.id), ['40']);
  assert.deepEqual(one.assignments.map(task => task.submission), ['not_submitted', 'unknown']);
  assert.equal(two.state, 'failed');
  assert.equal(separateSections.state, 'failed');
});

test('M2 tidak menyatakan nol kelas ketika galeri tidak dikenali', async () => {
  const result = await scanSemester(account, mockCampus('<form>Login</form>', {}, {}));
  assert.equal(result.state, 'failed');
  assert.equal(result.stage, 'daftar kelas aktif Spada');
});

test('halaman M2 dibatasi ke Preview uji, dengan Origin yang cocok dan tanpa cache', async t => {
  const env = process.env.VERCEL_ENV;
  const flag = process.env.M1_BROWSER_PROBE;
  t.after(() => {
    if (env === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = env;
    if (flag === undefined) delete process.env.M1_BROWSER_PROBE; else process.env.M1_BROWSER_PROBE = flag;
  });
  const url = 'https://example.test/api/m2-browser';
  process.env.VERCEL_ENV = 'production';
  process.env.M1_BROWSER_PROBE = '1';
  assert.equal((await browserProbe.fetch(new Request(url))).status, 404);
  process.env.VERCEL_ENV = 'preview';
  delete process.env.M1_BROWSER_PROBE;
  assert.equal((await browserProbe.fetch(new Request(url))).status, 404);
  process.env.M1_BROWSER_PROBE = '1';
  const response = await browserProbe.fetch(new Request(url));
  assert.match(response.headers.get('Cache-Control') ?? '', /no-store/);
  assert.match(await response.text(), /action="\/api\/m2-browser"/);
  const foreign = new Request(url, { method: 'POST', headers: { Origin: 'https://other.test' } });
  assert.equal((await browserProbe.fetch(foreign)).status, 403);
});
