import { campusForm, campusFormRequest, escapeHtml, probePage } from '../src/browser-probe.ts';
import { runOnce, settings } from '../src/m1.ts';

const path = '/api/m1-browser';
const page = (content: string, status?: number) => probePage('Uji koneksi Biruscraper', content, status);
const form = campusForm(path, 'Uji ini masuk dua kali melalui SIAKAD dan mencocokkan satu tugas dengan Moodle. Kredensial hanya dipakai selama permintaan ini.');

function result(message: string) {
  return page(`<p>${escapeHtml(message)}</p><p><a href="${path}">Kembali ke formulir</a></p>`);
}

export default {
  async fetch(request: Request) {
    const configInput = await campusFormRequest(request, page, form);
    if (configInput instanceof Response) return configInput;
    let config;
    try { config = settings({ ...process.env, M1_NIM: configInput.nim, M1_PASSWORD: configInput.password }); }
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
