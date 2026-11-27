import { createHash, timingSafeEqual } from 'node:crypto';
import { runOnce, settings } from '../src/m1.ts';

const digest = (value: string) => createHash('sha256').update(value).digest();
const headers = { 'Cache-Control': 'private, no-store' };

export default {
  async fetch(request: Request) {
    const secret = process.env.M1_RUN_SECRET;
    if (process.env.VERCEL_ENV !== 'preview' || !secret || secret.length < 32) return new Response(null, { status: 404, headers });
    if (!timingSafeEqual(digest(request.headers.get('authorization') ?? ''), digest('Bearer ' + secret))) {
      return new Response(null, { status: 401, headers });
    }
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST' } });
    let config;
    try { config = settings(process.env); }
    catch { return Response.json({ ok: false, stage: 'konfigurasi Preview' }, { status: 503, headers }); }
    const result = await runOnce(config);
    return Response.json(result, { status: result.ok ? 200 : 502, headers });
  },
};
