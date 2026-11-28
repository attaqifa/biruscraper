import { campusForm, campusFormRequest, escapeHtml, probePage } from '../src/browser-probe.ts';
import { scanSemester, summarizeSemester } from '../src/m2.ts';

const path = '/api/m2-browser';
const page = (content: string, status?: number) => probePage('Uji tugas semester aktif Biruscraper', content, status);
const form = campusForm(path, 'Uji ini membaca semua kelas pada galeri aktif Spada. Hasil memuat jumlah tugas dan durasi. Masukkan akun SIAKAD milik Anda. Kredensial hanya dipakai selama permintaan ini.');
const retry = `<p><a href="${path}">Kembali ke formulir</a></p>`;
const seconds = (ms: number) => `${(ms / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 3 })} detik`;

export default {
  async fetch(request: Request) {
    const config = await campusFormRequest(request, page, form);
    if (config instanceof Response) return config;
    const scan = summarizeSemester(await scanSemester(config));
    if (scan.state === 'failed') {
      return page(`<p>Uji berhenti di tahap ${escapeHtml(scan.stage)}. ${escapeHtml(scan.reason)}</p>${retry}`);
    }
    const classes = scan.classes.map(course => {
      const heading = `Kelas ${course.number}`;
      if ('listed' in course) {
        const count = course.state === 'partial' ? `${course.read} dari ${course.listed} detail terbaca, hasil sebagian` : `${course.read} tugas`;
        return `<li>${heading} — ${count}, ${course.duplicates} tautan berulang, ${seconds(course.durationMs)}</li>`;
      }
      if ('reason' in course) return `<li>${heading} — gagal diperiksa. ${escapeHtml(course.reason)}</li>`;
      return `<li>${heading} — LMS belum tertaut</li>`;
    }).join('');
    const tasks = scan.tasks;
    return page(`<p>${scan.state === 'complete' ? 'Pembacaan selesai.' : 'Pembacaan selesai sebagian.'} Total ${seconds(scan.durationMs)}, termasuk ${seconds(scan.linkedAtMs)} sampai galeri Spada terbuka.</p>
      <p><strong>${tasks.read} dari ${tasks.unique} tugas unik terbaca.</strong> ${tasks.submitted} sudah dikumpulkan, ${tasks.notSubmitted} belum ada pengumpulan, ${tasks.draft} draf, dan ${tasks.unknown} dengan status belum dikenal. ${tasks.noDue} tugas tanpa tenggat tercantum.</p>
      <h2>Hasil per kelas</h2><ul>${classes}</ul>${retry}`);
  },
};
