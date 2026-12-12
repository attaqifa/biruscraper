import assert from 'node:assert/strict';
import test from 'node:test';
import { GRADES_DATA_PATH, SIAKAD } from '../src/campus.ts';
import { parseGradeTerm } from '../src/grades.ts';

const term = '2025/2026 Ganjil';
const head = '<thead><tr><th>NO</th><th>KODE MK</th><th>NAMA MATA KULIAH</th><th>SKS</th><th>JAM</th><th>NILAI</th></tr></thead>';
const page = (rows: string, extra = '') => ({ url: new URL(SIAKAD + GRADES_DATA_PATH),
  body: `<div class="row"><table class="table">${head}<tbody>${rows}</tbody></table></div>${extra}` });
const row = (n: number, code: string, title: string, credits: string, grade: string) =>
  `<tr><td>${n}</td><td>${code}</td><td> ${title} </td><td>${credits}</td><td>4</td><td>${grade}</td></tr>`;

test('nilai per semester dibaca dari tabel SIAKAD dengan SKS dan huruf', () => {
  assert.deepEqual(parseGradeTerm(page(row(1, 'MK01', 'Basis Data', '3', 'B+') + row(2, 'MK02', 'Etika', '2', 'a')), term), {
    term, official_ips: null, courses: [
      { code: 'MK01', title: 'Basis Data', credits: 3, letter: 'B+', points: null },
      { code: 'MK02', title: 'Etika', credits: 2, letter: 'A', points: null },
    ] });
});

test('semester yang nilainya belum terbit tetap terbaca dan nilai kosong atau strip berarti belum terbit', () => {
  assert.deepEqual(parseGradeTerm(page(''), term), { term, official_ips: null, courses: [] });
  const pending = parseGradeTerm(page(row(1, 'MK01', 'Basis Data', '3', '') + row(2, 'MK02', 'Etika', '2', '-')), term);
  assert.deepEqual(pending?.courses.map(course => course.letter), [null, null]);
});

test('halaman lain, login, kolom berubah, atau SKS tidak wajar ditolak', () => {
  assert.equal(parseGradeTerm({ ...page(''), url: new URL(SIAKAD + '/beranda') }, term), null);
  assert.equal(parseGradeTerm(page('', '<form id="form_login"></form>'), term), null);
  assert.equal(parseGradeTerm({ ...page(''), body: page('').body.replace('<th>JAM</th>', '') }, term), null);
  assert.equal(parseGradeTerm(page(row(1, 'MK01', 'Basis Data', 'tiga', 'A')), term), null);
  assert.equal(parseGradeTerm(page(row(1, 'MK01', '', '3', 'A')), term), null);
  assert.equal(parseGradeTerm(page('', '<table></table>'), term), null);
});
