import { load } from 'cheerio';
import { unzipSync, strFromU8 } from 'fflate';
import { getResolvedPDFJS } from 'unpdf';
import { taskHints, type TaskHint } from './course-content.ts';

const maxBytes = 12 * 1024 * 1024;
const maxPages = 24;
const maxXmlBytes = 2 * 1024 * 1024;
const maxTextChars = 60_000;
export type MaterialScan = { hints: TaskHint[]; coverage: string };
export type MaterialText = { text: string; coverage: string; truncated: boolean };
type Part = { location?: string; lines: string[] };
type Window = 'first' | 'last';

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

async function pdfParts(bytes: Uint8Array, signal: AbortSignal, window: Window) {
  const { getDocument } = await getResolvedPDFJS();
  const document = getDocument({ data: bytes, useSystemFonts: false, maxImageSize: 16_777_216 });
  let total = 0;
  let first = 1;
  let last = 0;
  const parts: Part[] = [];
  try {
    const pdf = await document.promise;
    total = pdf.numPages;
    first = window === 'last' ? Math.max(1, total - maxPages + 1) : 1;
    last = window === 'last' ? total : Math.min(total, maxPages);
    for (let number = first; number <= last; number++) {
      signal.throwIfAborted();
      const page = await pdf.getPage(number);
      const blocks = await page.getTextContent();
      const text = blocks.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('');
      if (text.trim()) parts.push({ location: `Halaman ${number}`, lines: text.split('\n') });
      page.cleanup();
    }
  } finally { await document.destroy(); }
  const scanned = first === 1 && last === total ? `${total} halaman` : `halaman ${first}–${last} dari ${total}`;
  const unreadable = last - first + 1 - parts.length;
  return { parts, scanned, unreadable };
}

function officeParts(bytes: Uint8Array, kind: 'docx' | 'pptx', window: Window) {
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
  if (limited) return null;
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
  const selected = window === 'last' ? files.slice(-maxPages) : files.slice(0, maxPages);
  const parts = selected.map((path): Part => {
    const $ = load(strFromU8(entries[path]), { xml: true });
    const prefix = kind === 'docx' ? 'w' : 'a';
    const lines = $(`${prefix}\\:p`).map((_, p) => $(p).find(`${prefix}\\:t`).text()).get();
    const slide = slideNumber.get(path) ?? /slide(\d+)\.xml$/.exec(path)?.[1];
    return { location: slide ? `Slide ${slide}` : undefined, lines };
  });
  const coverage = !selected.length ? 'Tidak ada teks yang bisa diperiksa dalam file ini.' : kind === 'docx'
    ? 'Teks dokumen Word diperiksa.'
    : `${selected.length} slide${selected.length < files.length ? (window === 'last' ? ' terakhir' : ' pertama') : ''} dari ${files.length} diperiksa.`;
  return { parts, coverage };
}

type Kind = 'pdf' | 'docx' | 'pptx' | 'text';
function fileKind(response: Response, name: string, allowText: boolean): Kind | null {
  const extension = name.split('.').at(-1)?.toLowerCase();
  const mime = response.headers.get('Content-Type') ?? '';
  if (extension === 'pdf' || mime.startsWith('application/pdf')) return 'pdf';
  if (extension === 'docx' || extension === 'pptx') return extension;
  if (allowText && (extension === 'txt' || extension === 'md' || extension === 'csv' || mime.startsWith('text/plain'))) return 'text';
  return null;
}

export async function scanMaterial(response: Response, name: string, signal: AbortSignal): Promise<MaterialScan> {
  const kind = fileKind(response, name, false);
  if (!kind) {
    await response.body?.cancel();
    return { hints: [], coverage: 'Pemeriksaan tersedia untuk PDF teks, DOCX, dan PPTX. Buka file ini untuk membaca bagian akhirnya.' };
  }
  const bytes = await readBytes(response);
  if (!bytes) return { hints: [], coverage: 'File melebihi 12 MB. Buka file untuk membaca bagian akhirnya.' };
  signal.throwIfAborted();
  try {
    if (kind === 'pdf') {
      const { parts, scanned, unreadable } = await pdfParts(bytes, signal, 'last');
      const hints = parts.flatMap(part => taskHints(part.lines, part.location));
      const coverage = unreadable ? `Diperiksa ${scanned}. ${unreadable} halaman tanpa teks yang bisa dibaca.` : `Diperiksa ${scanned}.`;
      return { hints: hints.slice(-8), coverage };
    }
    const office = officeParts(bytes, kind as 'docx' | 'pptx', 'last');
    if (!office) return { hints: [], coverage: 'Isi dokumen terlalu besar untuk diperiksa. Buka file untuk membaca bagian akhirnya.' };
    return { hints: office.parts.flatMap(part => taskHints(part.lines, part.location)).slice(-8), coverage: office.coverage };
  } catch (error) {
    if (signal.aborted) throw error;
    return { hints: [], coverage: 'Teks file belum bisa dibaca. Buka file untuk memeriksa instruksinya.' };
  }
}

function joinParts(parts: Part[]) {
  const text = parts.map(part => {
    const body = part.lines.map(line => line.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n');
    return part.location ? `[${part.location}]\n${body}` : body;
  }).filter(Boolean).join('\n\n');
  return text.length > maxTextChars ? { text: text.slice(0, maxTextChars), truncated: true } : { text, truncated: false };
}

/** Reads the readable text of one file so an agent can summarise it; binary content never leaves the server. */
export async function readMaterialText(response: Response, name: string, signal: AbortSignal, window: Window = 'first'): Promise<MaterialText | null> {
  const kind = fileKind(response, name, true);
  if (!kind) { await response.body?.cancel(); return null; }
  const bytes = await readBytes(response);
  if (!bytes) return { text: '', coverage: 'File melebihi 12 MB dan tidak dibaca.', truncated: true };
  signal.throwIfAborted();
  try {
    if (kind === 'text') {
      const { text, truncated } = joinParts([{ lines: new TextDecoder().decode(bytes).split('\n') }]);
      return { text, truncated, coverage: 'Seluruh teks dibaca.' };
    }
    if (kind === 'pdf') {
      const { parts, scanned, unreadable } = await pdfParts(bytes, signal, window);
      const { text, truncated } = joinParts(parts);
      const coverage = `Dibaca ${scanned}.` + (unreadable ? ` ${unreadable} halaman tanpa teks (mungkin gambar atau hasil pindai).` : '');
      return { text, truncated, coverage };
    }
    const office = officeParts(bytes, kind, window);
    if (!office) return { text: '', coverage: 'Isi dokumen terlalu besar untuk dibaca.', truncated: true };
    return { ...joinParts(office.parts), coverage: office.coverage };
  } catch (error) {
    if (signal.aborted) throw error;
    return { text: '', coverage: 'Teks file belum bisa dibaca.', truncated: false };
  }
}
