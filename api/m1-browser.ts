import { runOnce, settings } from '../src/m1.ts';

const headers = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

const form = `<!doctype html>
<html lang="id">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Uji koneksi Biruscraper</title>
<main>
  <h1>Uji koneksi Biruscraper</h1>
  <p>Uji ini masuk dua kali melalui SIAKAD dan mencocokkan satu tugas dengan Moodle. Kredensial hanya dipakai selama permintaan ini.</p>
  <form method="post" autocomplete="off">
    <p><label>NIM <input name="nim" inputmode="numeric" pattern="[0-9]+" maxlength="30" required></label></p>
    <p><label>Kata sandi SIAKAD <input name="password" type="password" maxlength="256" required></label></p>
    <button type="submit">Jalankan uji</button>
  </form>
</main>
</html>`;

export default {
  async fetch(request: Request) {
    if (process.env.VERCEL_ENV !== 'preview' || process.env.M1_BROWSER_PROBE !== '1') {
      return new Response(null, { status: 404, headers });
    }
    if (request.method === 'GET') {
      return new Response(form, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
    }
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, POST' } });
    if (request.headers.get('origin') !== new URL(request.url).origin) return new Response(null, { status: 403, headers });
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') {
      return new Response(null, { status: 415, headers });
    }
    const values = new URLSearchParams(await request.text());
    const nim = values.get('nim') ?? '';
    const password = values.get('password') ?? '';
    if (!/^\d{1,30}$/.test(nim) || !password || password.length > 256) {
      return Response.json({ ok: false, stage: 'formulir' }, { status: 400, headers });
    }
    let config;
    try { config = settings({ ...process.env, M1_NIM: nim, M1_PASSWORD: password }); }
    catch { return Response.json({ ok: false, stage: 'konfigurasi Preview' }, { status: 503, headers }); }
    const signal = AbortSignal.timeout(90_000);
    const first = await runOnce(config, fetch, signal);
    if (!first.ok) return Response.json({ ok: false, attempts: [first] }, { status: 502, headers });
    const second = await runOnce(config, fetch, signal);
    return Response.json({ ok: second.ok, attempts: [first, second] }, { status: second.ok ? 200 : 502, headers });
  },
};
