export const probeHeaders = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  // Native form submissions need their Origin header for the strict check below.
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
};

export const escapeHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function probePage(title: string, content: string, status = 200) {
  const heading = escapeHtml(title);
  return new Response(`<!doctype html>
<html lang="id">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${heading}</title>
<main>
  <h1>${heading}</h1>
  ${content}
</main>
</html>`, { status, headers: { ...probeHeaders, 'Content-Type': 'text/html; charset=utf-8' } });
}

export function campusForm(path: string, description: string) {
  return `
  <p>${escapeHtml(description)}</p>
  <form method="post" action="${path}" autocomplete="off">
    <p><label>NIM <input name="nim" inputmode="numeric" pattern="[0-9]+" maxlength="30" required></label></p>
    <p><label>Kata sandi SIAKAD <input name="password" type="password" maxlength="256" required></label></p>
    <button type="submit">Jalankan uji</button>
  </form>`;
}

export async function campusFormRequest(request: Request, page: (content: string, status?: number) => Response, form: string) {
  // Both probes run within the existing, Vercel-protected test branch.
  if (process.env.VERCEL_ENV !== 'preview' || process.env.M1_BROWSER_PROBE !== '1') {
    return new Response(null, { status: 404, headers: probeHeaders });
  }
  if (request.method === 'GET') return page(form);
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...probeHeaders, Allow: 'GET, POST' } });
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return page('<p>Kiriman formulir ditolak karena alamat asalnya tidak cocok.</p>', 403);
  }
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') {
    return new Response(null, { status: 415, headers: probeHeaders });
  }
  const values = new URLSearchParams(await request.text());
  const nim = values.get('nim') ?? '';
  const password = values.get('password') ?? '';
  if (!/^\d{1,30}$/.test(nim) || !password.trim() || password.length > 256) {
    return page('<p>Isi NIM dan kata sandi untuk menjalankan uji. SIAKAD belum dihubungi.</p>' + form);
  }
  return { nim, password };
}
