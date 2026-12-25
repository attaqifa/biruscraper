import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { agentApi } from '../api/agent.ts';
import { agentTokenApi } from '../api/agent-token.ts';
import { readMaterialText } from '../src/material-tasks.ts';
import { createAgentToken } from '../src/m3/agent-token.ts';

const env = { BIRUS_CAMPUS_LOGIN_ENABLED: '1', SUPABASE_URL: 'https://project.example.test',
  SUPABASE_SECRET_KEY: 'sb_secret_test', BIRUS_CREDENTIAL_KEY: Buffer.alloc(32, 7).toString('base64url') };
const site = 'https://birus.example.test';
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const noCampus: typeof fetch = async () => { throw new Error('campus must not be contacted'); };

function database(answers: Record<string, unknown>) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const transport: typeof fetch = async (input, init) => {
    const name = new URL(String(input)).pathname.replace('/rest/v1/rpc/birus_', '');
    // Every agent request also touches the key; recorded only where a test asks about it.
    if (name === 'agent_touch' && !(name in answers)) return new Response(null, { status: 404 });
    calls.push({ name, args: JSON.parse(String(init?.body)) });
    if (!(name in answers)) return new Response(null, { status: 404 });
    return Response.json(answers[name]);
  };
  return { calls, transport };
}

const agentRequest = (query: string, token?: string) => new Request(`${site}/api/agent?${query}`,
  { headers: token ? { Authorization: `Bearer ${token}` } : {} });

test('API agen menolak token yang tidak berformat token agen tanpa menghubungi database', async () => {
  const db = database({});
  const api = agentApi(env, db.transport, noCampus);
  for (const token of [undefined, 'abc', 'birus_agent_short', 'x'.repeat(55)]) {
    assert.equal((await api(agentRequest('op=agenda', token))).status, 401);
  }
  assert.equal((await api(new Request(`${site}/api/agent?op=agenda`, { method: 'POST' }))).status, 405);
  assert.equal(db.calls.length, 0);
});

test('agenda dibaca dengan hash token, bukan token mentah', async () => {
  const { token, hash } = createAgentToken();
  const db = database({ agent_snapshot: { connection: 'connected', courses: [], assignments: [{ id: '42' }] } });
  const response = await agentApi(env, db.transport, noCampus)(agentRequest('op=agenda', token));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual((await response.json()).assignments, [{ id: '42' }]);
  assert.deepEqual(db.calls, [{ name: 'agent_snapshot', args: { p_token_hash: hash } }]);
  assert.equal(hash, sha(token));
  assert.ok(!JSON.stringify(db.calls).includes(token));
});

test('token yang dicabut atau kedaluwarsa ditolak', async () => {
  const { token } = createAgentToken();
  const db = database({ agent_snapshot: null, agent_assignment_access: null });
  const api = agentApi(env, db.transport, noCampus);
  assert.equal((await api(agentRequest('op=agenda', token))).status, 401);
  assert.equal((await api(agentRequest('op=assignment&id=42', token))).status, 401);
});

test('parameter tugas divalidasi dan status koneksi diteruskan tanpa login kampus', async () => {
  const { token } = createAgentToken();
  const cases: [string, unknown, number][] = [
    ['op=unknown', null, 400], ['op=assignment', null, 400], ['op=assignment&id=0', null, 400],
    ['op=assignment&id=42&file=' + 'a'.repeat(43), null, 400], ['op=attachment&id=42', null, 400],
    ['op=assignment&id=42', { owner: 'x', connection: 'connected', courseId: null, sealed: null }, 404],
    ['op=assignment&id=42', { owner: 'x', connection: 'reconnect', courseId: '10', sealed: null }, 409],
    ['op=attachment&id=42&file=' + 'a'.repeat(43), { owner: 'x', connection: 'disconnected', courseId: '10', sealed: null }, 409],
  ];
  for (const [query, access, status] of cases) {
    const db = database({ agent_assignment_access: access });
    assert.equal((await agentApi(env, db.transport, noCampus)(agentRequest(query, token))).status, status, query);
  }
});

const dashboardRequest = (body?: object, origin = site) => new Request(`${site}/api/agent-token`, {
  method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
  headers: { Cookie: `__Host-birus_session=${'s'.repeat(43)}`, Origin: origin, 'Content-Type': 'application/json' },
});

test('token agen hanya dibuat dari sesi dasbor dan disimpan sebagai hash', async () => {
  const db = database({ issue_agent_token: { createdAt: '2026-12-02T00:00:00Z', expiresAt: '2027-01-01T00:00:00Z' } });
  const api = agentTokenApi(env, db.transport);
  assert.equal((await api(dashboardRequest({ action: 'issue', app: 'codex' }, 'https://evil.example'))).status, 403);
  assert.equal((await api(dashboardRequest({ action: 'issue', app: 'codex', extra: 1 }))).status, 400);
  for (const bad of [{ action: 'issue' }, { action: 'issue', app: 'lama' }, { action: 'issue', app: 'cursor' }, { action: 'revoke', app: 'cursor' }]) {
    assert.equal((await api(dashboardRequest(bad))).status, 400);
  }
  assert.equal((await api(new Request(`${site}/api/agent-token`))).status, 401);
  const response = await api(dashboardRequest({ action: 'issue', app: 'codex' }));
  assert.equal(response.status, 201);
  const { token } = await response.json();
  assert.match(token, /^birus_agent_[A-Za-z0-9_-]{43}$/);
  assert.equal(db.calls.length, 1);
  assert.equal(db.calls[0].args.p_token_hash, sha(token));
  assert.equal(db.calls[0].args.p_session_hash, sha('s'.repeat(43)));
  assert.equal(db.calls[0].args.p_app, 'codex');
});

test('pencabutan token dan status mengikuti sesi dasbor', async () => {
  const db = database({ revoke_agent_token: true, agent_token_status: { token: null } });
  const api = agentTokenApi(env, db.transport);
  assert.equal((await api(dashboardRequest({ action: 'revoke', app: 'lama' }))).status, 204);
  assert.deepEqual(await (await api(dashboardRequest())).json(), { token: null });
  assert.equal((await agentTokenApi(env, database({ agent_token_status: null }).transport)(dashboardRequest())).status, 401);
});

test('setiap pembacaan memperpanjang kunci, dan kegagalannya tidak menghalangi data', async () => {
  const { token, hash } = createAgentToken();
  for (const answers of [{ agent_touch: null }, {}] as Record<string, unknown>[]) {
    const db = database({ agent_schedule: { connection: 'connected', schedule: null }, ...answers });
    assert.equal((await agentApi(env, db.transport, noCampus)(agentRequest('op=schedule', token))).status, 200);
    if ('agent_touch' in answers) assert.deepEqual(db.calls[0], { name: 'agent_touch', args: { p_token_hash: hash } });
  }
});

test('teks lampiran dibaca utuh untuk DOCX, PPTX berurutan, dan TXT; format lain ditolak', async () => {
  const read = (bytes: Uint8Array | string, name: string) =>
    readMaterialText(new Response(typeof bytes === 'string' ? bytes : new Uint8Array(bytes)), name, AbortSignal.timeout(5_000));
  const docx = zipSync({ 'word/document.xml': strToU8('<w:document><w:p><w:r><w:t>Soal 1</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t>Jelaskan   normalisasi.</w:t></w:r></w:p></w:document>') });
  assert.deepEqual(await read(docx, 'soal.docx'), { text: 'Soal 1\nJelaskan normalisasi.', truncated: false, coverage: 'Teks dokumen Word diperiksa.' });

  const pptx = zipSync({
    'ppt/presentation.xml': strToU8('<p:presentation><p:sldIdLst><p:sldId r:id="a"/><p:sldId r:id="b"/></p:sldIdLst></p:presentation>'),
    'ppt/_rels/presentation.xml.rels': strToU8('<Relationships><Relationship Id="a" Target="slides/slide2.xml"/><Relationship Id="b" Target="slides/slide1.xml"/></Relationships>'),
    'ppt/slides/slide1.xml': strToU8('<p:sld><a:p><a:r><a:t>Rubrik</a:t></a:r></a:p></p:sld>'),
    'ppt/slides/slide2.xml': strToU8('<p:sld><a:p><a:r><a:t>Pendahuluan</a:t></a:r></a:p></p:sld>'),
  });
  assert.equal((await read(pptx, 'materi.pptx'))?.text, '[Slide 1]\nPendahuluan\n\n[Slide 2]\nRubrik');
  assert.equal((await read('Kriteria A\nKriteria B', 'rubrik.txt'))?.text, 'Kriteria A\nKriteria B');
  assert.equal(await read(strToU8('binary'), 'program.exe'), null);
  assert.equal((await read('x'.repeat(70_000), 'panjang.txt'))?.truncated, true);
});

test('bacaan tugas yang baru dibuka dipakai ulang, dan batas baca Moodle menjawab 429 tanpa login kampus', async () => {
  const { token, hash } = createAgentToken();
  const access = { owner: 'x', connection: 'connected', courseId: '10', sealed: 'sealed' };
  const body = { id: '42', link: 'https://moodle.example/mod/assign/view.php?id=42', instructions: 'Buat ERD', attachments: [] };
  const cached = database({ agent_assignment_access: access, agent_read: { cached: body } });
  const hit = await agentApi(env, cached.transport, noCampus)(agentRequest('op=assignment&id=42', token));
  assert.equal(hit.status, 200);
  assert.deepEqual(await hit.json(), body);
  assert.deepEqual(cached.calls[1], { name: 'agent_read', args: { p_token_hash: hash, p_assignment_id: '42', p_file_id: '' } });

  const file = 'a'.repeat(43);
  const retryAt = new Date(Date.now() + 4 * 60_000).toISOString();
  const full = database({ agent_assignment_access: access, agent_read: { allowed: false, retryAt } });
  const limited = await agentApi(env, full.transport, noCampus)(agentRequest(`op=attachment&id=42&file=${file}`, token));
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '240');
  assert.match((await limited.json()).error, /Batas baca Moodle.*4 menit/);
  assert.equal(full.calls[1].args.p_file_id, file);
});
