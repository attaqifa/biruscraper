import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { agentApi } from '../api/agent.ts';
import { MOODLE, SIAKAD, SPADA } from '../src/campus.ts';
import { credentialVault } from '../src/m3/credentials.ts';
import { mcpApi } from '../api/mcp.ts';
import { createAgentToken } from '../src/m3/agent-token.ts';

const env = { BIRUS_CAMPUS_LOGIN_ENABLED: '1', SUPABASE_URL: 'https://project.example.test',
  SUPABASE_SECRET_KEY: 'sb_secret_test', BIRUS_CREDENTIAL_KEY: Buffer.alloc(32, 7).toString('base64url') };
const site = 'https://birus.example.test';
const noCampus: typeof fetch = async () => { throw new Error('campus must not be contacted'); };

function database(answers: Record<string, unknown>) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const transport: typeof fetch = async (input, init) => {
    const name = new URL(String(input)).pathname.replace('/rest/v1/rpc/birus_', '');
    if (name === 'agent_touch') return new Response(null, { status: 404 });
    calls.push({ name, args: JSON.parse(String(init?.body)) });
    if (!(name in answers)) return new Response(null, { status: 404 });
    return Response.json(answers[name]);
  };
  return { calls, transport };
}

const rpc = (method: string, params: object = {}, query = '', headers: Record<string, string> = {}) =>
  new Request(`${site}/api/mcp${query}`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers } });
const initialize = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } };

test('endpoint MCP menolak alamat tanpa token agen yang sah tanpa menghubungi database', async () => {
  const db = database({});
  const api = mcpApi(env, db.transport, noCampus);
  for (const query of ['', '?key=abc', '?key=birus_agent_short']) {
    assert.equal((await api(rpc('initialize', initialize, query))).status, 401, query);
  }
  const { token } = createAgentToken();
  const get = await api(new Request(`${site}/api/mcp?key=${token}`, { headers: { Accept: 'text/event-stream' } }));
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('Allow'), 'POST');
  assert.equal(db.calls.length, 0);
  assert.equal((await mcpApi({}, db.transport, noCampus)(rpc('initialize', initialize, `?key=${token}`))).status, 404);
});

test('klien jarak jauh hanya mendapat tool baca dan prompt yang tidak memakai file lokal', async () => {
  const { token } = createAgentToken();
  const api = mcpApi(env, database({}).transport, noCampus);
  const init = await api(rpc('initialize', initialize, `?key=${token}`));
  assert.equal(init.status, 200);
  assert.equal(init.headers.get('Cache-Control'), 'private, no-store');
  assert.equal((await init.json()).result.serverInfo.name, 'biruscraper');

  const tools = (await (await api(rpc('tools/list', {}, `?key=${token}`))).json()).result.tools as
    { name: string; annotations: { readOnlyHint: boolean } }[];
  assert.deepEqual(tools.map(tool => tool.name), ['list_agenda', 'get_assignment', 'read_attachment', 'get_academic_calendar', 'get_class_schedule', 'list_course_materials', 'get_course_material', 'read_course_material_file']);
  assert.ok(tools.every(tool => tool.annotations.readOnlyHint));
  const prompts = (await (await api(rpc('prompts/list', {}, `?key=${token}`))).json()).result.prompts as { name: string }[];
  assert.deepEqual(prompts.map(prompt => prompt.name), ['bantu-dari-materi', 'checklist-tugas']);
});

test('tool dijalankan lewat API agen dengan hash token dari alamat atau header', async () => {
  const { token, hash } = createAgentToken();
  for (const [query, headers] of [[`?key=${token}`, {}], ['', { Authorization: `Bearer ${token}` }]] as const) {
    const db = database({ agent_snapshot: { connection: 'connected', lastCompleteAt: null, courses: [{ courseKey: 'moodle:10', name: 'Basis Data' }],
      assignments: [{ id: '42', courseKey: 'moodle:10', title: 'ERD', submission: 'draft', status: 'Draft', due: 'Jumat' }] } });
    const response = await mcpApi(env, db.transport, noCampus)(rpc('tools/call',
      { name: 'list_agenda', arguments: { pending_only: true } }, query, headers));
    const result = (await response.json()).result;
    assert.equal(result.isError, undefined);
    assert.equal(JSON.parse(result.content[0].text).assignments[0].course, 'Basis Data');
    assert.deepEqual(db.calls, [{ name: 'agent_snapshot', args: { p_token_hash: hash } }]);
    assert.equal(hash, createHash('sha256').update(token).digest('hex'));
  }

  const revoked = database({ agent_snapshot: null });
  const result = (await (await mcpApi(env, revoked.transport, noCampus)(rpc('tools/call',
    { name: 'list_agenda', arguments: {} }, `?key=${token}`))).json()).result;
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /Token agen tidak valid/);
});


test('kalender akademik dijawab tanpa database atau kampus', async () => {
  const { token } = createAgentToken();
  const db = database({});
  const call = async (args: object) => {
    const response = await mcpApi(env, db.transport, noCampus)(rpc('tools/call',
      { name: 'get_academic_calendar', arguments: args }, `?key=${token}`));
    const result = (await response.json()).result;
    assert.equal(result.isError, undefined);
    return JSON.parse(result.content[0].text) as { today: string;
      events: { title: string; starts_on: string; ends_on: string; state: string }[] };
  };
  const all = await call({});
  assert.ok(all.events.some(event => event.title === 'Ujian Akhir Semester (UAS)' && event.starts_on === '2026-12-14'));
  const upcoming = await call({ upcoming_only: true });
  assert.deepEqual(upcoming.events, all.events.filter(event => event.ends_on >= upcoming.today));
  assert.equal(db.calls.length, 0);
});

test('jadwal kuliah menolak token tidak sah dan hanya mengembalikan hari yang diminta', async () => {
  const { token } = createAgentToken();
  const call = async (answer: unknown, args: object = {}) => {
    const db = database({ agent_schedule: answer });
    const response = await mcpApi(env, db.transport, noCampus)(rpc('tools/call',
      { name: 'get_class_schedule', arguments: args }, `?key=${token}`));
    return (await response.json()).result as { isError?: boolean; content: { text: string }[] };
  };

  assert.equal((await call(null)).isError, true);

  const meetings = [1, 2, 3, 4, 5, 6, 7].map(weekday => ({ weekday, starts_at: '07:00', ends_at: '08:40',
    code: `MK0${weekday}`, title: 'Basis Data', lecturer: null, room: null, link: null }));
  const answer = { connection: 'connected', schedule: { failed: false,
    checked_at: '2026-12-01T00:00:00Z', week: { term: '2026/2027 Ganjil', class_name: 'TI-1A', meetings } } };
  assert.equal((await call(answer)).content[0].text.match(/MK0\d/g)?.length, 7);
  const today = (await call(answer, { day: 'today' })).content[0].text;
  const tomorrow = (await call(answer, { day: 'tomorrow' })).content[0].text;
  const code = (value: string) => Number(value.match(/MK0(\d)/)![1]);
  assert.equal(today.match(/MK0\d/g)?.length, 1);
  assert.equal(code(tomorrow), code(today) % 7 + 1);
  assert.match((await call({ ...answer, schedule: null })).content[0].text, /belum pernah terbaca/);
});

test('akses materi menolak token lama, mata kuliah lain, dan kuota habis sebelum login kampus', async () => {
  const { token, hash } = createAgentToken();
  const access = { owner: 'example', connection: 'connected', available: true, sealed: 'sealed', materialsEnabled: true };
  for (const [permission, budget, status] of [
    [null, null, 401],
    [{ ...access, materialsEnabled: false }, null, 403],
    [{ ...access, available: false }, null, 404],
    [access, { allowed: false }, 429],
  ] as const) {
    const db = database({ agent_course_content_access: permission, agent_read: budget });
    const response = await agentApi(env, db.transport, noCampus)(new Request(site + '/api/agent?op=course-materials&course=10', { headers: { Authorization: 'Bearer ' + token } }));
    assert.equal(response.status, status);
    assert.deepEqual(db.calls[0], { name: 'agent_course_content_access', args: { p_token_hash: hash, p_course_id: '10' } });
    assert.equal(db.calls.length, status === 429 ? 2 : 1);
  }
});

test('MCP jarak jauh mencari materi tanpa tugas formal dan membaca file yang ditemukan', async () => {
  const { token } = createAgentToken();
  const sealed = credentialVault(env.BIRUS_CREDENTIAL_KEY).seal('owner-fixture', { nim: '12345', password: 'test-only' });
  const db = database({ agent_course_content_access: {
    owner: 'owner-fixture', connection: 'connected', available: true, materialsEnabled: true, sealed,
  }, agent_read: { allowed: true } });
  const campusCalls: string[] = [];
  const campus: typeof fetch = async input => {
    const url = new URL(String(input));
    campusCalls.push(url.href);
    const html: Record<string, string> = {
      [SIAKAD + '/']: '<form id="form_login" method="POST" action="/login"><input name="username"><input name="password"></form>',
      [SIAKAD + '/login']: '{"output":"ok"}',
      [SIAKAD + '/beranda']: '<span class="username-hide-on-mobile">12345</span><a class="ajaxify" href="/menu-lms">LMS</a>',
      [SIAKAD + '/menu-lms/first_load/yes']: '<a href="' + SPADA + '/sso">Connect to LMS Polinema</a>',
      [SPADA + '/sso']: '<main>Spada</main>',
      [MOODLE + '/course/view.php?id=10']: '<body class="course-10"><main id="region-main"><div class="course-content"><section class="section" id="section-1"><h2 class="sectionname">Minggu 1</h2><div id="module-21" class="modtype_page"><div class="activityinstance"><a href="/mod/page/view.php?id=21">Normalisasi</a></div></div></section></div></main></body>',
      [MOODLE + '/mod/page/view.php?id=21']: '<body class="course-10"><main id="region-main"><div class="generalbox"><p>Kunci komposit terdiri dari beberapa kolom.</p><a href="/pluginfile.php/30/mod_page/content/1/latihan.txt">Latihan</a></div></main></body>',
      [MOODLE + '/pluginfile.php/30/mod_page/content/1/latihan.txt?forcedownload=1']: 'Uraikan langkah mencapai bentuk normal ketiga.',
    };
    assert.ok(Object.hasOwn(html, url.href), url.href);
    return new Response(html[url.href], { headers: { 'Content-Type': url.pathname.endsWith('.txt') ? 'text/plain' : 'text/html' } });
  };
  const api = mcpApi(env, db.transport, campus);
  const call = async (name: string, args: object) => {
    const response = await api(rpc('tools/call', { name, arguments: args }, '', { Authorization: 'Bearer ' + token }));
    assert.equal(response.status, 200);
    return (await response.json()).result;
  };
  const catalog = await call('list_course_materials', { course_id: '10' });
  assert.equal(catalog.isError, undefined);
  assert.match(catalog.content[0].text, /Normalisasi/);
  const detail = await call('get_course_material', { course_id: '10', material_id: '21' });
  assert.equal(detail.isError, undefined);
  assert.match(detail.content[0].text, /Kunci komposit/);
  const file = detail.content[0].text.match(/"id":"([A-Za-z0-9_-]{43})","name":"latihan.txt"/)?.[1];
  assert.ok(file);
  const document = await call('read_course_material_file', { course_id: '10', material_id: '21', file_id: file });
  assert.equal(document.isError, undefined);
  assert.match(document.content[0].text, /Uraikan langkah mencapai bentuk normal ketiga/);
  const unknown = await call('get_course_material', { course_id: '10', material_id: '22' });
  assert.equal(unknown.isError, true);
  assert.ok(!campusCalls.some(url => url.includes('/mod/page/view.php?id=22')));
  assert.ok(db.calls.every(call => !JSON.stringify(call).includes(token)));
});

test('tugas yang ditandai selesai tidak ikut daftar tertunda', async () => {
  const { token } = createAgentToken();
  const task = { courseKey: 'moodle:10', submission: 'not_submitted', status: 'No attempt', due: null };
  const db = database({ agent_snapshot: { connection: 'connected', lastCompleteAt: null, courses: [], assignments: [
    { ...task, id: '1', title: 'Kertas', markedAt: '2026-12-25T01:00:00Z' }, { ...task, id: '2', title: 'Moodle', markedAt: null }] } });
  const list = async (args: object) => JSON.parse((await (await mcpApi(env, db.transport, noCampus)(rpc('tools/call',
    { name: 'list_agenda', arguments: args }, `?key=${token}`))).json()).result.content[0].text).assignments
    .map((item: { id: string; marked_done: boolean }) => [item.id, item.marked_done]);
  assert.deepEqual(await list({ pending_only: true }), [['2', false]]);
  assert.deepEqual(await list({}), [['1', true], ['2', false]]);
});
