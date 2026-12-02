import { load } from 'cheerio';
import { unzipSync, strFromU8 } from 'fflate';
import { getResolvedPDFJS } from 'unpdf';
import { taskHints, type TaskHint } from './course-content.ts';

const maxBytes = 12 * 1024 * 1024;
const maxPages = 24;
const maxXmlBytes = 2 * 1024 * 1024;
export type MaterialScan = { hints: TaskHint[]; coverage: string };

async function readBytes(response: Response) {
  if (!response.body || Number(response.headers.get('Content-Length')) > maxBytes) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (let item = await reader.read(); !item.done; item = await reader.read()) {
      size += item.value.byteLength;
      if (size > maxBytes) { await reader.cancel(); return null; }
      chunks.push(item.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

async function scanPdf(bytes: Uint8Array, signal: AbortSignal): Promise<MaterialScan> {
  const { getDocument } = await getResolvedPDFJS();
  const document = getDocument({ data: bytes, useSystemFonts: false, maxImageSize: 16_777_216 });
  let total = 0;
  let first = 1;
  let readable = 0;
  const hints: TaskHint[] = [];
  try {
    const pdf = await document.promise;
    total = pdf.numPages;
    first = Math.max(1, total - maxPages + 1);
    for (let number = total; number >= first; number--) {
      signal.throwIfAborted();
      const page = await pdf.getPage(number);
      const blocks = await page.getTextContent();
      const text = blocks.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('');
      if (text.trim()) {
        readable++;
        if (hints.length < 8) hints.unshift(...taskHints(text.split('\n'), `Halaman ${number}`));
      }
      page.cleanup();
    }
  } finally { await document.destroy(); }
  const scanned = first === 1 ? `${total} halaman` : `halaman ${first}–${total} dari ${total}`;
  const unreadable = total - first + 1 - readable;
  const coverage = unreadable ? `Diperiksa ${scanned}. ${unreadable} halaman tanpa teks yang bisa dibaca.` : `Diperiksa ${scanned}.`;
  return { hints: hints.slice(-8), coverage };
}

function scanOffice(bytes: Uint8Array, kind: 'docx' | 'pptx'): MaterialScan {
  let xmlSize = 0;
  let limited = false;
  const deckPath = 'ppt/presentation.xml';
  const deckRels = 'ppt/_rels/presentation.xml.rels';
  const isSlide = (name: string) => /^ppt\/slides\/slide[1-9]\d*\.xml$/.test(name);
  const entries = unzipSync(bytes, { filter: ({ name, originalSize }) => {
    const relevant = kind === 'docx' ? name === 'word/document.xml' : isSlide(name) || name === deckPath || name === deckRels;
    if (!relevant) return false;
    xmlSize += originalSize;
    if (xmlSize > maxXmlBytes) { limited = true; return false; }
    return true;
  } });
  if (limited) return { hints: [], coverage: 'Isi dokumen terlalu besar untuk diperiksa. Buka file untuk membaca bagian akhirnya.' };
  let files = Object.keys(entries).filter(path => kind === 'docx' || isSlide(path)).sort((left, right) => left.localeCompare(right, 'en', { numeric: true }));
  const slideNumber = new Map<string, string>();
  if (kind === 'pptx' && entries[deckPath] && entries[deckRels]) {
    const relations = load(strFromU8(entries[deckRels]), { xml: true });
    const targets = new Map<string, string>();
    relations('Relationship').each((_, node) => {
      const id = relations(node).attr('Id');
      const target = relations(node).attr('Target');
      if (id && target) targets.set(id, target.startsWith('/') ? target.slice(1) : 'ppt/' + target);
    });
    const $ = load(strFromU8(entries[deckPath]), { xml: true });
    $('p\\:sldId').each((index, node) => {
      const path = targets.get($(node).attr('r:id') ?? '');
      if (path && isSlide(path) && entries[path]) slideNumber.set(path, String(index + 1));
    });
    if (slideNumber.size) files = [...slideNumber.keys()];
  }
  const selected = files.slice(-maxPages);
  const hints = selected.flatMap(path => {
    const $ = load(strFromU8(entries[path]), { xml: true });
    const prefix = kind === 'docx' ? 'w' : 'a';
    const lines = $(`${prefix}\\:p`).map((_, p) => $(p).find(`${prefix}\\:t`).text()).get();
    const slide = slideNumber.get(path) ?? /slide(\d+)\.xml$/.exec(path)?.[1];
    return taskHints(lines, slide ? `Slide ${slide}` : undefined);
  });
  const coverage = !selected.length ? 'Tidak ada teks yang bisa diperiksa dalam file ini.' : kind === 'docx'
    ? 'Teks dokumen Word diperiksa.' : `${selected.length} slide${selected.length < files.length ? ' terakhir' : ''} dari ${files.length} diperiksa.`;
  return { hints: hints.slice(-8), coverage };
}

export async function scanMaterial(response: Response, name: string, signal: AbortSignal): Promise<MaterialScan> {
  const extension = name.split('.').at(-1)?.toLowerCase();
  const pdf = extension === 'pdf' || response.headers.get('Content-Type')?.startsWith('application/pdf');
  if (!pdf && extension !== 'docx' && extension !== 'pptx') {
    await response.body?.cancel();
    return { hints: [], coverage: 'Pemeriksaan tersedia untuk PDF teks, DOCX, dan PPTX. Buka file ini untuk membaca bagian akhirnya.' };
  }
  const bytes = await readBytes(response);
  if (!bytes) return { hints: [], coverage: 'File melebihi 12 MB. Buka file untuk membaca bagian akhirnya.' };
  signal.throwIfAborted();
  try { return pdf ? await scanPdf(bytes, signal) : scanOffice(bytes, extension as 'docx' | 'pptx'); }
  catch (error) {
    if (signal.aborted) throw error;
    return { hints: [], coverage: 'Teks file belum bisa dibaca. Buka file untuk memeriksa instruksinya.' };
  }
}
