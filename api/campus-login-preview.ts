import { campusForm, probeHeaders, probePage } from '../src/browser-probe.ts';
import member from './member.ts';

const path = '/api/campus-login-preview';
const page = (body: string, status = 200) => probePage('Uji masuk dengan SIAKAD', body, status);
const form = campusForm(path, 'Masukkan akun SIAKAD milik Anda. Uji ini memeriksa sesi masuk dan keluar. Kata sandi hanya digunakan untuk memverifikasi login dan tidak disimpan.');
const signedIn = `<p><strong>Sesi Biruscraper aktif.</strong> Muat ulang halaman untuk memeriksa sesi, lalu klik Keluar.</p>
  <form method="post" action="${path}"><input type="hidden" name="action" value="logout"><button type="submit">Keluar</button></form>`;

const loginErrors = new Map([
  [400, 'Periksa NIM dan kata sandi yang dimasukkan.'],
  [401, 'SIAKAD belum menyetujui login. Periksa kredensial atau kebutuhan verifikasi tambahan.'],
  [429, 'Terlalu banyak percobaan masuk. Coba lagi beberapa menit.'],
  [502, 'Koneksi ke SIAKAD belum dapat diverifikasi. Coba lagi nanti.'],
]);

export function campusLoginPreview(env: NodeJS.ProcessEnv, memberFetch = member.fetch) {
  return async (request: Request) => {
    if (env.VERCEL_ENV !== 'preview' || env.BIRUS_CAMPUS_LOGIN_ENABLED !== '1') {
      return new Response(null, { status: 404, headers: probeHeaders });
    }
    if (request.method !== 'GET' && request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { ...probeHeaders, Allow: 'GET, POST' } });
    }
    const url = new URL(request.url);
    const headers = new Headers({ 'Content-Type': 'application/json', Origin: url.origin });
    const cookie = request.headers.get('Cookie');
    if (cookie) headers.set('Cookie', cookie);
    const memberRequest = (input?: object) => memberFetch(new Request(new URL('/api/member', url), {
      method: input ? 'POST' : 'GET', headers, body: input ? JSON.stringify(input) : undefined,
    }));

    if (request.method === 'GET') {
      const state = await memberRequest();
      if (state.status === 200) return page(signedIn);
      if (state.status === 401) return page(form);
      return page('<p>Pemeriksaan sesi belum tersedia. Coba lagi nanti.</p>', 503);
    }
    if (request.headers.get('Origin') !== url.origin) return page('<p>Alamat asal permintaan tidak cocok.</p>', 403);
    if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/x-www-form-urlencoded') {
      return page('<p>Format formulir tidak didukung.</p>', 415);
    }
    const text = await request.text();
    if (text.length > 4096) return page('<p>Ukuran formulir melebihi batas.</p>', 413);
    const values = new URLSearchParams(text);
    const action = values.get('action');
    if (action !== null && action !== 'logout') return page('<p>Aksi formulir tidak didukung.</p>', 400);
    const result = await memberRequest(action === 'logout' ? { action } : {
      action: 'login', nim: values.get('nim'), password: values.get('password'), autoSync: false,
    });
    const session = result.headers.get('Set-Cookie');
    if (result.ok && session) {
      return new Response(null, { status: 303, headers: { ...probeHeaders, Location: path, 'Set-Cookie': session } });
    }
    if (action === 'logout') return page('<p>Sesi belum dapat ditutup. Muat ulang halaman untuk memeriksa statusnya.</p>', 503);
    return page(`<p>${loginErrors.get(result.status) ?? 'Layanan login Preview belum tersedia. Coba lagi nanti.'}</p>${form}`);
  };
}

export default { fetch: campusLoginPreview(process.env) };
