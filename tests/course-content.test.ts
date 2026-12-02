import assert from 'node:assert/strict';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { MOODLE } from '../src/campus.ts';
import { courseSections, materialAsset, materialDetail } from '../src/course-content.ts';
import { scanMaterial } from '../src/material-tasks.ts';

const source = (path: string, body: string) => ({ url: new URL(path, MOODLE), body });
const entry = (id: number, type: string, name: string, description = '') => `<li id="module-${id}" class="activity modtype_${type}">
  <div class="activityinstance"><a href="/mod/${type}/view.php?id=${id}"><span class="instancename">${name}
    <span class="accesshide">${type}</span></span></a></div>${description}</li>`;

test('daftar isi mengikuti urutan Moodle dan menampilkan tautan tugas di dalam catatan', () => {
  const sections = courseSections(source('/course/view.php?id=10', `<body class="course-10"><main id="region-main">
    <div class="course-content"><ul><li class="section" id="section-0"><h3 class="sectionname">Umum</h3></li>
    <li class="section" id="section-2"><h3 class="sectionname">Praktikum basis data</h3>
      <div class="summarytext"><p>Tugas mandiri</p><p>Kumpulkan hasil percobaan.</p></div><ul>
      ${entry(3, 'resource', 'Bahan praktikum')}
      ${entry(2, 'page', 'Petunjuk', '<div class="contentafterlink"><a href="/mod/assign/view.php?id=22">Kirim laporan</a></div>')}
      ${entry(11, 'assign', 'Laporan praktikum')}
      </ul></li></ul></div></main></body>`), '10');
  assert.deepEqual(sections.map(section => section.title), ['Praktikum basis data']);
  assert.deepEqual(sections[0].items.map(item => [item.id, item.title, item.kind]), [
    ['3', 'Bahan praktikum', 'resource'], ['2', 'Petunjuk', 'page'], ['11', 'Laporan praktikum', 'assign'],
  ]);
  assert.match(sections[0].hints[0].text, /Tugas mandiri/);
  assert.equal(sections[0].items[1].embedded[0].href, MOODLE + '/mod/assign/view.php?id=22');
});

test('halaman materi mengambil file Moodle dan cuplikan tugas dari isi kelas yang sesuai', () => {
  const page = source('/mod/page/view.php?id=2', `<body class="course-10"><main id="region-main"><div class="generalbox">
    <h2>Materi</h2><a href="/pluginfile.php/32/mod_page/content/1/Modul%201.pdf">Modul</a>
    <a href="https://example.com/pluginfile.php/32/mod_page/content/1/luar.pdf">Eksternal</a>
    <h2>Latihan mandiri</h2><p>Kerjakan latihan 1 dan 2.</p></div></main></body>`);
  const material = { id: '2', kind: 'page' } as const;
  const detail = materialDetail(page, '10', material);
  assert.equal(detail?.hints[0].text, 'Latihan mandiri\nKerjakan latihan 1 dan 2.');
  assert.deepEqual(detail.files.map(file => file.name), ['Modul 1.pdf']);
  assert.equal(materialDetail(page, '99', material), null);
  assert.equal(materialAsset('/pluginfile.php/32/mod_folder/content/0/Modul.pdf', page.url, 'resource'), null);
});

function tinyPdf() {
  const stream = 'BT /F1 18 Tf 72 600 Td (Tugas mandiri) Tj 0 -24 Td (Kumpulkan laporan praktikum.) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const start = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return String(start).padStart(10, '0') + ' 00000 n \n';
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}

test('pemeriksaan PDF menemukan instruksi pada halaman terakhir dan melaporkan halaman tanpa teks', async () => {
  const result = await scanMaterial(new Response(tinyPdf()), 'materi.pdf', AbortSignal.timeout(10_000));
  assert.match(result.coverage, /2 halaman.*1 halaman tanpa teks/);
  assert.deepEqual(result.hints, [{ text: 'Tugas mandiri\nKumpulkan laporan praktikum.', location: 'Halaman 2' }]);
});

test('pemeriksaan Office menyertakan instruksi latihan dan nomor slide jika tersedia', async () => {
  const docx = zipSync({ 'word/document.xml': strToU8('<w:document><w:p><w:r><w:t>Tugas akhir</w:t></w:r></w:p></w:document>') });
  const pptx = zipSync({
    'ppt/presentation.xml': strToU8('<p:presentation><p:sldIdLst><p:sldId r:id="second"/><p:sldId r:id="first"/></p:sldIdLst></p:presentation>'),
    'ppt/_rels/presentation.xml.rels': strToU8('<Relationships><Relationship Id="first" Target="slides/slide1.xml"/><Relationship Id="second" Target="slides/slide10.xml"/></Relationships>'),
    'ppt/slides/slide1.xml': strToU8('<p:sld><a:p><a:r><a:t>Unggah file jawaban</a:t></a:r></a:p></p:sld>'),
    'ppt/slides/slide10.xml': strToU8('<p:sld><a:p><a:r><a:t>Pengantar</a:t></a:r></a:p></p:sld>'),
  });
  const scan = (bytes: Uint8Array, name: string) => scanMaterial(new Response(new Uint8Array(bytes)), name, AbortSignal.timeout(5_000));
  assert.equal((await scan(docx, 'materi.docx')).hints[0].text, 'Tugas akhir');
  assert.equal((await scan(pptx, 'materi.pptx')).hints[0].location, 'Slide 2');
});
