import { load } from 'cheerio';
import { CookieJar } from 'tough-cookie';

export const SIAKAD = 'https://siakad.polinema.ac.id';
export const SPADA = 'https://slc.polinema.ac.id';
export const MOODLE = 'https://lmsslc.polinema.ac.id';
const origins = new Set([SIAKAD, SPADA, MOODLE]);
export class CampusError extends Error {}

export function campusUrl(value: string, base: string) {
  const url = new URL(value, base);
  // The official SIAKAD connector advertises an HTTP link to Spada.
  if (url.protocol === 'http:' && url.hostname === new URL(SPADA).hostname && !url.port) {
    url.protocol = 'https:';
  }
  if (!origins.has(url.origin) || url.username || url.password) {
    throw new CampusError('Tujuan navigasi berada di luar layanan kampus yang diverifikasi.');
  }
  return url;
}

export type Page = { url: URL; body: string };
export const compact = (s: string) => s.replace(/\s+/g, ' ').trim();

export class CampusSession {
  private jar = new CookieJar();
  private transport: typeof fetch;
  private signal: AbortSignal;

  constructor(transport: typeof fetch = fetch, signal = AbortSignal.timeout(90_000)) {
    this.transport = transport;
    this.signal = signal;
  }

  async read(target: string, loginForm?: URLSearchParams, ajaxMenu = false): Promise<Page> {
    let url = campusUrl(target, SIAKAD);
    let form = loginForm;
    for (let redirect = 0; redirect <= 10; redirect++) {
      const headers = new Headers();
      if (ajaxMenu && url.origin === SIAKAD) headers.set('X-Requested-With', 'XMLHttpRequest');
      if (form) {
        if (url.href !== SIAKAD + '/login') throw new CampusError('Tujuan formulir login tidak cocok.');
        headers.set('X-Requested-With', 'XMLHttpRequest');
        headers.set('Origin', SIAKAD);
        headers.set('Referer', SIAKAD + '/');
      }
      const cookies = await this.jar.getCookieString(url.href);
      if (cookies) headers.set('Cookie', cookies);
      const response = await this.transport(url, {
        method: form ? 'POST' : 'GET', body: form, headers, redirect: 'manual',
        signal: AbortSignal.any([this.signal, AbortSignal.timeout(20_000)]),
      });
      for (const cookie of response.headers.getSetCookie()) {
        await this.jar.setCookie(cookie, url.href, { ignoreError: true });
      }
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const next = response.headers.get('location');
        await response.body?.cancel();
        if (!next) throw new CampusError('Pengalihan kampus tidak menyertakan tujuan.');
        if (form && [307, 308].includes(response.status)) throw new CampusError('Formulir login dialihkan sebelum dikonfirmasi.');
        form = undefined;
        url = campusUrl(next, url.href);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new CampusError('Kampus mengembalikan HTTP ' + response.status + '.');
      }
      return { url, body: await response.text() };
    }
    throw new CampusError('Pengalihan kampus melebihi batas.');
  }
}

export async function signIn(session: CampusSession, nim: string, password: string) {
  const entry = await session.read(SIAKAD + '/');
  const $ = load(entry.body);
  const form = $('#form_login');
  if (form.length !== 1 || form.attr('method')?.toLowerCase() !== 'post'
    || campusUrl(form.attr('action') ?? '', entry.url.href).href !== SIAKAD + '/login'
    || !form.find('input[name=username]').length || !form.find('input[name=password]').length) {
    throw new CampusError('Formulir login resmi tidak dikenali.');
  }
  if (form.find('[name*=captcha i], [name=otp], iframe[src*=captcha i]').length) {
    throw new CampusError('Kampus meminta verifikasi interaktif.');
  }
  const fields = new URLSearchParams();
  form.find('input[type=hidden][name]').each((_, el) => {
    fields.append($(el).attr('name')!, $(el).attr('value') ?? '');
  });
  fields.set('username', nim);
  fields.set('password', password);
  const reply = await session.read(SIAKAD + '/login', fields);
  let result;
  try { result = JSON.parse(reply.body); } catch { throw new CampusError('Balasan login kampus tidak dikenali.'); }
  if (result?.output !== 'ok') throw new CampusError('Login belum disetujui SIAKAD. Periksa akun atau verifikasi tambahan.');
  const home = await session.read(SIAKAD + '/beranda');
  if (home.url.origin !== SIAKAD || load(home.body)('#form_login').length) {
    throw new CampusError('SIAKAD mengembalikan halaman login setelah autentikasi.');
  }
  return home;
}
