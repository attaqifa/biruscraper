import { runOnce, settings } from '../src/m1.ts';

const headers = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  // Native form submissions need their Origin header for the strict check below.
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
};

function page(content: string, status = 200) {
  return new Response(`<!doctype html>
<html lang="id">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Uji koneksi Biruscraper</title>
<main>
  <h1>Uji koneksi Biruscraper</h1>
  ${content}
</main>
</html>`, { status, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
}

const form = `
  <p>Uji ini masuk dua kali melalui SIAKAD dan mencocokkan satu tugas dengan Moodle. Kredensial hanya dipakai selama permintaan ini.</p>
  <form method="post" action="/api/m1-browser" autocomplete="off">
    <p><label>NIM <input name="nim" inputmode="numeric" pattern="[0-9]+" maxlength="30" required></label></p>
    <p><label>Kata sandi SIAKAD <input name="password" type="password" maxlength="256" required></label></p>
    <button type="submit">Jalankan uji</button>
  </form>`;

function result(message: string) {
  const safeMessage = message.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return page(`<p>${safeMessage}</p><p><a href="/api/m1-browser">Kembali ke formulir</a></p>`);
}

export default {
  async fetch(request: Request) {
    if (process.env.VERCEL_ENV !== 'preview' || process.env.M1_BROWSER_PROBE !== '1') {
      return new Response(null, { status: 404, headers });
    }
    if (request.method === 'GET') {
      return page(form);
    }
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, POST' } });
    if (request.headers.get('origin') !== new URL(request.url).origin) {
      return page('<p>Kiriman formulir ditolak karena alamat asalnya tidak cocok.</p>', 403);
    }
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') {
      return new Response(null, { status: 415, headers });
    }
    const values = new URLSearchParams(await request.text());
    const nim = values.get('nim') ?? '';
    const password = values.get('password') ?? '';
    if (!/^\d{1,30}$/.test(nim) || !password.trim() || password.length > 256) {
      return result('Isi NIM dan kata sandi untuk menjalankan uji. SIAKAD belum dihubungi.');
    }
    let config;
    try { config = settings({ ...process.env, M1_NIM: nim, M1_PASSWORD: password }); }
    catch { return result('Konfigurasi pembanding Moodle di Preview belum lengkap. SIAKAD belum dihubungi.'); }
    const signal = AbortSignal.timeout(90_000);
    const first = await runOnce(config, fetch, signal);
    if (!first.ok) return result(`Percobaan 1 berhenti di tahap ${first.stage}. ${first.reason} (${first.durationMs} ms)`);
    const second = await runOnce(config, fetch, signal);
    if (!second.ok) {
      return result(`Percobaan 1 cocok dengan Moodle (${first.durationMs} ms). Percobaan 2 berhenti di tahap ${second.stage}. ${second.reason} (${second.durationMs} ms)`);
    }
    return result(`Identitas, status pengumpulan, dan tenggat cocok pada kedua sesi baru. Percobaan 1 membutuhkan ${first.durationMs} ms dan percobaan 2 membutuhkan ${second.durationMs} ms.`);
  },
};
