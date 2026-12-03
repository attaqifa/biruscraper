// Local stdio MCP server. It only holds a revocable Biruscraper agent token;
// campus passwords and cookies stay inside the Biruscraper deployment.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { agentBody, agentServer } from '../src/agent-tools.ts';

const base = process.env.BIRUS_URL;
const token = process.env.BIRUS_AGENT_TOKEN;
if (!base || !URL.canParse(base) || !token) {
  console.error('Set BIRUS_URL (e.g. https://biruscraper.vercel.app) and BIRUS_AGENT_TOKEN.');
  process.exit(1);
}
const origin = new URL(base).origin;
if (!origin.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
  console.error('BIRUS_URL must use HTTPS.');
  process.exit(1);
}

async function call(params: Record<string, string>) {
  const url = new URL('/api/agent', origin);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: 'error',
    signal: AbortSignal.timeout(60_000) }).catch(() => { throw new Error(`Biruscraper di ${origin} tidak bisa dihubungi.`); });
  return agentBody(response);
}

await agentServer(call, { local: true }).connect(new StdioServerTransport());
