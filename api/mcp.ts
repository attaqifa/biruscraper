import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { agentBody, agentServer } from '../src/agent-tools.ts';
import { isAgentToken } from '../src/m3/agent-token.ts';
import { bearer, reply } from '../src/m3/http.ts';
import { agentApi } from './agent.ts';

/**
 * Remote MCP endpoint for apps that connect from the cloud (Claude web/mobile/desktop connectors).
 * Phase 1 authenticates with the member's agent token, either in `?key=` (connectors without sign-in)
 * or as a Bearer header. Tools run the /api/agent handler in-process, so limits and caching are shared.
 */
export function mcpApi(env: NodeJS.ProcessEnv, database: typeof fetch = fetch, campus: typeof fetch = fetch) {
  const agent = agentApi(env, database, campus);
  return async (request: Request): Promise<Response> => {
    if (env.BIRUS_CAMPUS_LOGIN_ENABLED !== '1') return reply(404);
    const url = new URL(request.url);
    const token = url.searchParams.get('key') ?? bearer(request);
    if (!isAgentToken(token)) {
      return reply(401, { error: 'Alamat konektor tidak valid. Salin alamat baru dari menu Akun → Akses asisten AI.' });
    }
    // Stateless: no standalone SSE stream (GET) and no sessions to end (DELETE).
    if (request.method !== 'POST') {
      const response = reply(405);
      response.headers.set('Allow', 'POST');
      return response;
    }

    const call = async (params: Record<string, string>) => {
      const target = new URL('/api/agent', url.origin);
      for (const [name, value] of Object.entries(params)) target.searchParams.set(name, value);
      return agentBody(await agent(new Request(target, { headers: { Authorization: `Bearer ${token}` }, signal: request.signal })));
    };
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true,
      maxRequestBodySize: 64 * 1024 });
    await agentServer(call, { local: false }).connect(transport);
    const response = await transport.handleRequest(request);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  };
}

export default { fetch: mcpApi(process.env) };
