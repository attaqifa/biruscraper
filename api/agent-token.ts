import { createAgentToken } from '../src/m3/agent-token.ts';
import { reply } from '../src/m3/http.ts';
import { sessionHash } from '../src/m3/session.ts';
import { supabaseStore } from '../src/m3/supabase.ts';

const apps = ['claude', 'codex', 'antigravity'];

export function agentTokenApi(env: NodeJS.ProcessEnv, database: typeof fetch = fetch) {
  return async (request: Request): Promise<Response> => {
    if (env.BIRUS_CAMPUS_LOGIN_ENABLED !== '1') return reply(404);
    if (request.method !== 'GET' && request.method !== 'POST') return reply(405);
    const hash = sessionHash(request);
    if (!hash) return reply(401);

    try {
      const store = supabaseStore(env, database);
      if (request.method === 'GET') {
        const status = await store.rpc<object | null>('agent_token_status', { p_session_hash: hash });
        return status ? reply(200, status) : reply(401);
      }

      if (request.headers.get('Origin') !== new URL(request.url).origin) return reply(403);
      if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return reply(415);
      const text = await request.text();
      if (text.length > 256) return reply(413);
      let input: unknown;
      try { input = JSON.parse(text); } catch { return reply(400); }
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 2) return reply(400);
      const { action, app } = input as { action?: unknown; app?: unknown };
      // 'lama' is a key made before keys were per app: it can only be revoked.
      if (typeof app !== 'string' || !(apps.includes(app) || (action === 'revoke' && app === 'lama'))) return reply(400);

      if (action === 'revoke') {
        return await store.rpc<boolean>('revoke_agent_token', { p_session_hash: hash, p_app: app }) ? reply(204) : reply(401);
      }
      if (action !== 'issue') return reply(400);
      const issued = createAgentToken();
      const result = await store.rpc<{ createdAt: string; expiresAt: string } | null>('issue_agent_token',
        { p_session_hash: hash, p_token_hash: issued.hash, p_app: app });
      return result ? reply(201, { token: issued.token, ...result }) : reply(401);
    } catch {
      return reply(503, { error: 'Layanan token belum tersedia.' });
    }
  };
}

export default { fetch: agentTokenApi(process.env) };
