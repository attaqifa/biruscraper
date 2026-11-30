import { createHash } from 'node:crypto';
import { load } from 'cheerio';
import calendar from '../src/academic-calendar.json' with { type: 'json' };

const page = new URL(calendar.source.page);
const signal = AbortSignal.timeout(25_000);
const response = await fetch(page, { redirect: 'error', signal });
if (!response.ok) throw new Error(`Halaman kalender Polinema merespons HTTP ${response.status}.`);

const $ = load(await response.text());
const downloads = new Set($('a[href]').toArray().flatMap(link => {
  if (!/^download file$/i.test($(link).text().trim())) return [];
  const url = URL.parse($(link).attr('href')!, page);
  return url?.origin === page.origin && /\.pdf$/i.test(url.pathname) ? [url.href] : [];
}));
if (downloads.size !== 1) throw new Error('Tautan PDF kalender resmi tidak ditemukan secara unik.');
const [download] = downloads;
if (download !== calendar.source.pdf) throw new Error(`Tautan PDF berubah. Periksa revisinya di ${calendar.source.page}`);

const pdf = await fetch(download, { redirect: 'error', signal });
if (!pdf.ok) throw new Error(`PDF kalender Polinema merespons HTTP ${pdf.status}.`);
const digest = createHash('sha256').update(Buffer.from(await pdf.arrayBuffer())).digest('hex');
if (digest !== calendar.source.sha256) throw new Error(`Isi PDF berubah. Periksa revisinya di ${calendar.source.page}`);
console.log(`PDF kalender ${calendar.year} cocok dengan sumber tanggal yang tersimpan.`);
