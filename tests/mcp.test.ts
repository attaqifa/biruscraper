import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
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
  assert.deepEqual(tools.map(tool => tool.name), ['list_agenda', 'get_assignment', 'read_attachment']);
  assert.ok(tools.every(tool => tool.annotations.readOnlyHint));
  const prompts = (await (await api(rpc('prompts/list', {}, `?key=${token}`))).json()).result.prompts as { name: string }[];
  assert.deepEqual(prompts.map(prompt => prompt.name), ['checklist-tugas']);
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
