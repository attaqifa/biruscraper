import { escapeHtml, probeHeaders, probePage } from '../src/browser-probe.ts';
import member from './member.ts';
import { isUuid } from '../src/m3/supabase.ts';

const path = '/api/m3-browser';
const page = (content: string, status = 200) => probePage('Uji isolasi akun Biruscraper', content, status);
const configured = (env: NodeJS.ProcessEnv) => env.VERCEL_ENV === 'preview' && env.BIRUS_M3_ENABLED === '1' && env.M3_BROWSER_PROBE === '1';
const form = `<p>Uji memakai dua akun sintetis yang sudah disiapkan di Supabase.</p>
  <form method="post" action="${path}" autocomplete="off">
    <p><label>Kata sandi akun A <input type="password" name="password_a" autocomplete="off" maxlength="256" required></label></p>
    <p><label>Kata sandi akun B <input type="password" name="password_b" autocomplete="off" maxlength="256" required></label></p>
    <button type="submit">Jalankan uji</button>
  </form>`;

type Snapshot = { account?: { connection?: string }; assignments?: { id: string; title: string; submission: string }[] };
class ProbeError extends Error {}

async function authenticate(origin: URL, key: string, letter: 'a' | 'b', password: string) {
  const response = await fetch(new URL('/auth/v1/token?grant_type=password', origin), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `birus-m3-${letter}@example.com`, password }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ProbeError('Login akun uji belum berhasil.');
  }
  const result = await response.json() as { access_token?: unknown; user?: { id?: unknown } };
  if (typeof result.access_token !== 'string' || !isUuid(result.user?.id)) throw new ProbeError('Sesi akun uji belum valid.');
  return { token: result.access_token, id: result.user.id };
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ProbeError(message);
}

async function verifyMemberFlow(url: URL, passwordA: string, passwordB: string) {
  const supabase = URL.parse(process.env.SUPABASE_URL ?? '');
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  check(supabase?.protocol === 'https:' && supabase.href === supabase.origin + '/' && key?.startsWith('sb_publishable_') && key, 'Konfigurasi Supabase belum siap.');
  const [a, b] = await Promise.all([authenticate(supabase, key, 'a', passwordA), authenticate(supabase, key, 'b', passwordB)]);
  check(a.id !== b.id, 'Akun A dan B identik.');
  const api = (token?: string, input?: object) => member.fetch(new Request(new URL('/api/member', url), {
    method: input ? 'POST' : 'GET', body: input ? JSON.stringify(input) : undefined,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
  }));
  const snapshot = async (token: string) => {
    const response = await api(token);
    check(response.status === 200, 'Sesi akun belum dapat membuka data anggota.');
    return response.json() as Promise<Snapshot>;
  };
  const ownTask = (data: Snapshot, label: 'A' | 'B', submission: 'submitted' | 'not_submitted') => {
    check(data.assignments?.length === 1 && data.assignments[0].title === `Tugas sintetis ${label}` &&
      data.assignments[0].id === '42' && data.assignments[0].submission === submission, 'Data tugas kedua akun tidak lolos pencocokan.');
  };
  check((await api()).status === 401, 'Permintaan tanpa sesi tidak tertolak.');
  const [beforeA, beforeB] = await Promise.all([snapshot(a.token), snapshot(b.token)]);
  ownTask(beforeA, 'A', 'submitted');
  ownTask(beforeB, 'B', 'not_submitted');
  check(beforeA.account?.connection === 'connected' && beforeB.account?.connection === 'connected', 'Sambungkan kembali fixture sebelum mengulang uji.');
  check((await api(a.token, { action: 'disconnect', user_id: b.id })).status === 400, 'API menerima ID pemilik dari permintaan.');
  const [first, second] = await Promise.all([api(a.token, { action: 'refresh' }), api(a.token, { action: 'refresh' })]);
  check(first.status === 202 && second.status === 202, 'Dua permintaan perbarui tidak diterima.');
  const initial = await first.json() as { jobId?: unknown };
  const repeated = await second.json() as { jobId?: unknown };
  check(isUuid(initial.jobId) && initial.jobId === repeated.jobId, 'Permintaan perbarui menghasilkan pekerjaan terpisah.');
  check((await api(a.token, { action: 'disconnect' })).status === 204, 'Akun A belum dapat memutus koneksinya.');
  const [afterA, afterB] = await Promise.all([snapshot(a.token), snapshot(b.token)]);
  ownTask(afterA, 'A', 'submitted');
  ownTask(afterB, 'B', 'not_submitted');
  check(afterA.account?.connection === 'disconnected' && afterB.account?.connection === 'connected', 'Pemutusan akun A mengubah koneksi akun lain.');
  check((await api(a.token, { action: 'refresh' })).status === 409, 'Akun yang terputus masih dapat menjadwalkan pekerjaan.');
}

export default {
  async fetch(request: Request) {
    if (!configured(process.env)) return new Response(null, { status: 404, headers: probeHeaders });
    if (request.method === 'GET') return page(form);
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...probeHeaders, Allow: 'GET, POST' } });
    const url = new URL(request.url);
    if (request.headers.get('origin') !== url.origin) return page('<p>Alamat asal permintaan tidak cocok.</p>', 403);
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') return page('<p>Format formulir tidak didukung.</p>', 415);
    const encoded = await request.text();
    if (encoded.length > 4096) return page('<p>Ukuran formulir melebihi batas.</p>', 413);
    const values = new URLSearchParams(encoded);
    const a = values.get('password_a');
    const b = values.get('password_b');
    if (!a || !b || a.length > 256 || b.length > 256) return page(form, 400);
    try {
      await verifyMemberFlow(url, a, b);
      return page('<p>Uji M3 lulus. Dua akun melihat status berbeda untuk tugas yang sama, dua permintaan membuat satu pekerjaan, dan akun B tetap tersambung setelah akun A diputus.</p>');
    } catch (error) {
      const message = error instanceof ProbeError ? error.message : 'Respons Supabase belum dapat diverifikasi.';
      return page(`<p>Uji M3 berhenti. ${escapeHtml(message)}</p>${form}`, 422);
    }
  },
};
