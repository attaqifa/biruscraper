import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import next from 'next';
import agent from '../api/agent.ts';
import agentToken from '../api/agent-token.ts';
import assignment from '../api/assignment.ts';
import courseContent from '../api/course-content.ts';
import mcp from '../api/mcp.ts';
import member from '../api/member.ts';
import sync from '../api/member-sync.ts';
import telegram from '../api/telegram.ts';
import telegramLink from '../api/telegram-link.ts';

const port = Number(process.env.PORT ?? 3000);
const origin = 'http://localhost:' + port;
const app = next({ dev: true, dir: 'web', webpack: true, hostname: 'localhost', port });
await app.prepare();
const handle = app.getRequestHandler();
const routes = new Map([['/api/member', member], ['/api/member-sync', sync], ['/api/assignment', assignment],
  ['/api/course-content', courseContent], ['/api/agent', agent], ['/api/agent-token', agentToken],
  ['/api/telegram', telegram], ['/api/telegram-link', telegramLink], ['/api/mcp', mcp]]);
createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', origin);
  const route = routes.get(url.pathname);
  if (!route) return handle(req, res);
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4096) { res.writeHead(413).end(); return; }
      chunks.push(chunk);
    }
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(key, value);
    const controller = new AbortController();
    res.once('close', () => { if (!res.writableFinished) controller.abort(); });
    const response = await route.fetch(new Request(url, { method: req.method, headers, signal: controller.signal,
      body: chunks.length ? Buffer.concat(chunks).toString() : undefined }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), res);
    else res.end();
  } catch {
    if (!res.headersSent && !res.destroyed) res.writeHead(503).end();
    else res.destroy();
  }
}).listen(port, 'localhost', () => console.log(origin));
