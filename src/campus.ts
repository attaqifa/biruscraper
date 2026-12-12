import { load } from 'cheerio';
import { CookieJar } from 'tough-cookie';

export const SIAKAD = 'https://siakad.polinema.ac.id';
export const SPADA = 'https://slc.polinema.ac.id';
export const MOODLE = 'https://lmsslc.polinema.ac.id';
export const ATTENDANCE_DATA_PATH = '/mahasiswa/presensi/load_DataPresensiPerSemester/';
export const GRADES_DATA_PATH = '/mahasiswa/akademik/load_DataAkademikPerSemester/';
const termData = new Set([SIAKAD + ATTENDANCE_DATA_PATH, SIAKAD + GRADES_DATA_PATH]);
const origins = new Set([SIAKAD, SPADA, MOODLE]);
export class CampusError extends Error {}
export class CampusAuthRequired extends CampusError {}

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

  readAttendance(semester: string, signal: AbortSignal) {
    if (!/^20\d{2}[12]$/.test(semester)) throw new CampusError('Semester presensi tidak valid.');
    return this.read(SIAKAD + ATTENDANCE_DATA_PATH, new URLSearchParams({ idThnSem: semester }), true, signal);
  }

  // Semester codes end in 1 (ganjil), 2 (genap), or 3 (antara/pendek).
  readGrades(semester: string, signal: AbortSignal) {
    if (!/^20\d{2}[123]$/.test(semester)) throw new CampusError('Semester nilai tidak valid.');
    return this.read(SIAKAD + GRADES_DATA_PATH, new URLSearchParams({ idThnSem: semester }), true, signal);
  }

  async readAssignmentFile(target: URL) {
    if (target.origin !== MOODLE || target.username || target.password
      || !/^\/pluginfile\.php\/[1-9]\d*\/mod_assign\/(?:intro|introattachment|activityattachment)\/.+/.test(target.pathname)) {
      throw new CampusError('Alamat lampiran Moodle tidak valid.');
    }
    return this.readMoodleAsset(target);
  }

  readCourseAsset(target: URL) {
    const file = /^\/pluginfile\.php\/[1-9]\d*\/mod_(?:resource|folder|page)\/content\/.+/.test(target.pathname);
    const resource = target.pathname === '/mod/resource/view.php'
      && /^\?id=[1-9]\d{0,19}&redirect=1$/.test(target.search);
    if (target.origin !== MOODLE || target.username || target.password || (!file && !resource)) {
      throw new CampusError('Alamat file materi Moodle tidak valid.');
    }
    return this.readMoodleAsset(target);
  }

  private async readMoodleAsset(target: URL) {
    const cookie = await this.jar.getCookieString(target.href);
    return this.transport(target, {
      headers: cookie ? { Cookie: cookie } : undefined,
      redirect: 'manual', signal: this.signal,
    });
  }

  async read(target: string, postForm?: URLSearchParams, ajaxMenu = false, requestSignal = this.signal): Promise<Page> {
    let url = campusUrl(target, SIAKAD);
    let form = postForm;
    for (let redirect = 0; redirect <= 10; redirect++) {
      const headers = new Headers();
      if (ajaxMenu && url.origin === SIAKAD) headers.set('X-Requested-With', 'XMLHttpRequest');
      if (form) {
        const login = url.href === SIAKAD + '/login';
        if (!login && !(ajaxMenu && termData.has(url.href))) {
          throw new CampusError('Tujuan formulir kampus tidak cocok.');
        }
        headers.set('X-Requested-With', 'XMLHttpRequest');
        headers.set('Origin', SIAKAD);
        headers.set('Referer', SIAKAD + (login ? '/' : '/beranda'));
      }
      const cookies = await this.jar.getCookieString(url.href);
      if (cookies) headers.set('Cookie', cookies);
      const response = await this.transport(url, {
        method: form ? 'POST' : 'GET', body: form, headers, redirect: 'manual',
        signal: AbortSignal.any([this.signal, requestSignal, AbortSignal.timeout(20_000)]),
      });
      for (const cookie of response.headers.getSetCookie()) {
        await this.jar.setCookie(cookie, url.href, { ignoreError: true });
      }
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const next = response.headers.get('location');
        await response.body?.cancel();
        if (!next) throw new CampusError('Pengalihan kampus tidak menyertakan tujuan.');
        if (form && [307, 308].includes(response.status)) throw new CampusError('Formulir kampus dialihkan sebelum dikonfirmasi.');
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
    throw new CampusAuthRequired('Kampus meminta verifikasi interaktif.');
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
  if (typeof result?.output !== 'string') throw new CampusError('Balasan login kampus tidak dikenali.');
  if (result.output !== 'ok') throw new CampusAuthRequired('Login belum disetujui SIAKAD. Periksa akun atau verifikasi tambahan.');
  const home = await session.read(SIAKAD + '/beranda');
  if (home.url.origin !== SIAKAD || load(home.body)('#form_login').length) {
    throw new CampusError('SIAKAD mengembalikan halaman login setelah autentikasi.');
  }
  return home;
}

export function uniqueLink(page: Page, selector: string, accept: (label: string, href: URL) => boolean, parent = false) {
  const $ = load(page.body);
  const found = new Set<string>();
  for (const el of $(selector).toArray()) {
    const anchor = $(el);
    const raw = anchor.attr('href');
    if (!raw) continue;
    const href = new URL(raw, page.url);
    if (accept(compact((parent ? anchor.parent() : anchor).text()), href)) found.add(href.href);
  }
  if (found.size !== 1) throw new CampusError('Tautan yang sesuai tidak ditemukan secara unik.');
  return campusUrl([...found][0], page.url.href);
}

export async function verifyCampusIdentity(session: CampusSession, nim: string, password: string, setStage?: (stage: string) => void) {
  setStage?.('login SIAKAD');
  const home = await signIn(session, nim, password);
  setStage?.('identitas SIAKAD');
  const $ = load(home.body);
  const identity = compact($('.username-hide-on-mobile').first().text());
  if (!identity) throw new CampusError('Identitas pada menu akun tidak ditemukan.');
  if (!identity.split(/[^\p{L}\p{N}]+/u).includes(nim)) throw new CampusAuthRequired('Identitas pada menu akun tidak cocok.');
  return home;
}

export async function openSpada(session: CampusSession, nim: string, password: string, setStage?: (stage: string) => void,
  onVerifiedHome?: (home: Page) => Promise<void>) {
  const home = await verifyCampusIdentity(session, nim, password, setStage);
  await onVerifiedHome?.(home);
  setStage?.('menu LMS');
  const menu = uniqueLink(home, 'a.ajaxify[href]', (label, url) => label === 'LMS' && url.origin === SIAKAD);
  // SIAKAD's sidebar adds this suffix when loading the LMS menu.
  menu.pathname = menu.pathname.replace(/\/$/, '') + '/first_load/yes';
  const connector = await session.read(menu.href, undefined, true);
  setStage?.('konektor Spada');
  const entry = uniqueLink(connector, 'a[href]', (label, url) =>
    /connect to lms polinema/i.test(label) && url.hostname === new URL(SPADA).hostname);
  let spada = await session.read(entry.href);
  if (spada.url.origin !== SPADA) throw new CampusError('Konektor tidak membuka Spada.');
  const landing = load(spada.body);
  if (landing('script:not([src])').toArray().some(el => landing(el).text().trim() === 'window.location=String(window.location);')) {
    spada = await session.read(spada.url.href);
  }
  if (spada.url.origin !== SPADA) throw new CampusError('Daftar kelas tidak terbuka di Spada.');
  return spada;
}

export function campusErrorMessage(error: unknown) {
  if (error instanceof CampusError) return error.message;
  if (error instanceof TypeError) {
    const code = (error.cause as NodeJS.ErrnoException | undefined)?.code;
    return typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? 'Koneksi gagal (' + code + ').' : 'Koneksi atau alamat navigasi tidak valid.';
  }
  if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)) return 'Batas waktu koneksi terlampaui.';
  return 'Respons kampus belum dapat dibaca.';
}
