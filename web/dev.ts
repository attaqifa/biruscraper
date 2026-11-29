import { createServer } from 'node:http';
import next from 'next';
import member from '../api/member.ts';
import sync from '../api/member-sync.ts';

const port = Number(process.env.PORT ?? 3000);
const origin = 'http://localhost:' + port;
const app = next({ dev: true, dir: 'web', webpack: true, hostname: 'localhost', port });
await app.prepare();
const handle = app.getRequestHandler();
createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', origin);
  const route = url.pathname === '/api/member' ? member : url.pathname === '/api/member-sync' ? sync : null;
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
    const response = await route.fetch(new Request(url, { method: req.method, headers,
      body: chunks.length ? Buffer.concat(chunks).toString() : undefined }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
  } catch { res.writeHead(503).end(); }
}).listen(port, 'localhost', () => console.log(origin));
