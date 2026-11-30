import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAttendance, parseKrs, krsPath } from '../src/academics.ts';
import { ATTENDANCE_DATA_PATH, SIAKAD } from '../src/campus.ts';

const term = '2026/2027 Ganjil';
const attendance = (rows: string) => ({ url: new URL(SIAKAD + ATTENDANCE_DATA_PATH),
  body: `<table><thead><tr><th>NO</th><th>MATA KULIAH</th><th>PERTEMUAN</th>
    <th>TANGGAL</th><th>ALPHA</th><th>IJIN</th><th>SAKIT</th></tr></thead><tbody>${rows}</tbody></table>` });
const detail = (n: number, course: string, alpha: string, excused: string, sick: string) =>
  `<tr><td>${n}</td><td>${course}</td><td>1</td><td>11-11-2026</td><td>${alpha}</td><td>${excused}</td><td>${sick}</td></tr>`;
const summary = '<tr><td colspan="4">Jumlah</td><td>1:20</td><td>0:15</td><td>0:5</td></tr>'
  + '<tr><td colspan="4">Total AIS</td><td colspan="3">1:40</td></tr>';

test('presensi menjumlahkan durasi per mata kuliah dan memeriksa total dari SIAKAD', () => {
  const rows = detail(1, 'Basis Data', '1:0', '0:0', '0:0') + detail(2, 'Basis Data', '0:20', '0:0', '0:05')
    + detail(3, 'Algoritma', '0:0', '0:15', '0:0');
  assert.deepEqual(parseAttendance(attendance(rows + summary), term), { term, courses: [
    { title: 'Algoritma', unexcused: 0, excused: 15, sick: 0 },
    { title: 'Basis Data', unexcused: 80, excused: 0, sick: 5 },
  ] });
  assert.equal(parseAttendance(attendance(rows), term), null);
  assert.equal(parseAttendance(attendance(rows + summary.replace('1:40', '1:50')), term), null);
});

test('presensi kosong dari tabel resmi berbeda dari kegagalan membaca halaman', () => {
  assert.deepEqual(parseAttendance(attendance('<tr><td colspan="7">Tidak ada data</td></tr>'), term), { term, courses: [] });
  assert.equal(parseAttendance(attendance(''), term), null);
});

test('tanggal cetak KRS dibaca terpisah dari informasi validasi', () => {
  const page = { url: new URL(SIAKAD + krsPath + '/first_load/yes'),
    body: '<div>Cetak KRS dapat dilakukan mulai tanggal <b>10-08-2026</b> sampai dengan tanggal 14-09-2026</div>' };
  assert.deepEqual(parseKrs(page, term), { term, print_starts_on: '2026-08-10', print_ends_on: '2026-09-14' });
  assert.equal(parseKrs({ ...page, body: page.body.replace('14-09-2026', '31-09-2026') }, term), null);
});
