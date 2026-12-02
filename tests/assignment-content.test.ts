import assert from 'node:assert/strict';
import test from 'node:test';
import { assignmentContent } from '../src/assignments.ts';
import { CampusAuthRequired, MOODLE } from '../src/campus.ts';

const url = new URL(`${MOODLE}/mod/assign/view.php?id=21`);
const contents = (body: string) => assignmentContent({ url,
  body: `<body id="page-mod-assign-view" class="course-10 context-33"><main id="region-main">${body}</main></body>` }, '21', '10');

test('membaca instruksi dan hanya menawarkan lampiran dosen pada tugas yang sama', () => {
  const detail = contents(`<div id="intro"><p>Baca soal.</p><p>Unggah jawaban.<br>Gunakan PDF.</p>
    <a href="/pluginfile.php/33/mod_assign/introattachment/0/Soal%20Uji.pdf?token=ignore">Soal Uji</a>
    <a href="/pluginfile.php/33/mod_assign/introattachment/0/Soal%20Uji.pdf">Duplikat</a>
    <a href="/pluginfile.php/34/mod_assign/introattachment/0/lain.pdf"></a>
    <a href="https://example.com/pluginfile.php/33/mod_assign/introattachment/0/lain.pdf"></a></div>
    <a href="/pluginfile.php/33/assignsubmission_file/submission_files/1/jawaban.pdf">Jawaban mahasiswa</a>`);
  assert.equal(detail?.instructions, 'Baca soal.\nUnggah jawaban.\nGunakan PDF.');
  assert.equal(detail.attachments.length, 1);
  assert.equal(detail.attachments[0].name, 'Soal Uji.pdf');
  assert.equal(detail.attachments[0].url.search, '?forcedownload=1');
});

test('membedakan tugas tanpa lampiran, halaman salah, dan sesi Moodle yang habis', () => {
  assert.deepEqual(contents(''), { instructions: '', attachments: [] });
  assert.equal(assignmentContent({ url, body: '<main id="region-main"></main>' }, '21', '10'), null);
  assert.throws(() => assignmentContent({ url, body: '<body id="page-login-index"></body>' }, '21', '10'), CampusAuthRequired);
});
