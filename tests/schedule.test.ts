import assert from 'node:assert/strict';
import test from 'node:test';
import { SIAKAD } from '../src/campus.ts';
import { parseSchedule } from '../src/schedule.ts';
import { countdown, nextMeeting, todayMeetings } from '../web/app/model.ts';

const url = new URL(SIAKAD + '/mahasiswa/jadwal/index/gm/akademik/first_load/yes');
const row = (day: string, time: string, code = 'MK01', title = 'Rekayasa Perangkat Lunak', link = '#') => '<tr>'
  + '<td>1</td><td>' + day + '</td><td>' + time + '</td><td>' + code + '</td><td>' + title + '</td>'
  + '<td>Dosen Contoh</td><td>Lab A</td><td>123</td><td>exam-secret</td><td><a href="' + link + '"></a></td></tr>';
const page = (rows: string) => ({ url, body: '<h3>Tahun Akademik : 2026/2027 Ganjil</h3><h3>Kelas : UJI-1</h3>'
  + '<table id="mytable"><thead><tr><th>NO</th><th>HARI</th><th>JAM</th><th>KODE MK</th><th>MATA KULIAH</th>'
  + '<th>DOSEN</th><th>RUANG</th><th>IDZOOM</th><th>PASSCODE</th><th>LINK URL</th></tr></thead><tbody>' + rows + '</tbody></table>' });

test('jadwal SIAKAD mengurutkan jam, mengabaikan duplikat, dan menyimpan lokasi yang tersedia', () => {
  const friday = row("Jum'at", '08:00 - 10:00', 'MK02', 'Basis Data', 'https://kelas.example.test/join');
  const monday = row('Senin', '09:30 - 11:00', 'MK01', 'Rekayasa Perangkat Lunak', 'javascript:alert(1)');
  const result = parseSchedule(page(friday + monday + friday));
  assert.deepEqual(result, { term: '2026/2027 Ganjil', class_name: 'UJI-1', meetings: [
    { weekday: 1, starts_at: '09:30', ends_at: '11:00', code: 'MK01', title: 'Rekayasa Perangkat Lunak',
      lecturer: 'Dosen Contoh', room: 'Lab A', link: null },
    { weekday: 5, starts_at: '08:00', ends_at: '10:00', code: 'MK02', title: 'Basis Data',
      lecturer: 'Dosen Contoh', room: 'Lab A', link: 'https://kelas.example.test/join' },
  ] });
});

test('jadwal kosong resmi berbeda dari jadwal yang gagal dibaca', () => {
  const good = row('Senin', '09:30 - 11:00');
  assert.deepEqual(parseSchedule(page('<tr><td colspan="10">Tidak ada data</td></tr>'))?.meetings, []);
  assert.equal(parseSchedule(page(row('Senin', '09:30 - 11:00', 'MK01', 'Contoh', SIAKAD + '/')))?.meetings[0].link, null);
  assert.equal(parseSchedule(page('')), null);
  assert.equal(parseSchedule(page(good + row('Selasa', '11:00 - 10:00'))), null);
  assert.equal(parseSchedule({ ...page(good), url: new URL('/beranda', SIAKAD) }), null);
});

test('kelas berikutnya memakai hari WIB dan berpindah minggu setelah kelas terakhir', () => {
  const meetings = parseSchedule(page(row('Senin', '00:30 - 02:00') + row('Jumat', '09:00 - 11:00', 'MK02')))!.meetings;
  assert.equal(nextMeeting(meetings, Date.parse('2026-11-29T17:01:00Z'))?.daysAway, 0);
  assert.equal(nextMeeting(meetings, Date.parse('2026-11-29T17:30:00Z'))?.meeting.code, 'MK01');
  assert.equal(nextMeeting(meetings, Date.parse('2026-11-29T17:30:01Z'))?.meeting.code, 'MK02');
  assert.equal(nextMeeting(meetings, Date.parse('2026-12-04T02:30:00Z'))?.daysAway, 3);
});

test('kuliah hari ini memakai tanggal WIB walau masih hari sebelumnya di UTC', () => {
  const meetings = parseSchedule(page(row('Senin', '00:30 - 02:00') + row('Jumat', '09:00 - 11:00', 'MK02')))!.meetings;
  const [first, ...rest] = todayMeetings(meetings, Date.parse('2026-11-29T17:01:00Z'));
  assert.equal(rest.length, 0);
  assert.equal(new Date(first.start).toISOString(), '2026-11-29T17:30:00.000Z');
  assert.equal(new Date(first.end).toISOString(), '2026-11-29T19:00:00.000Z');
  assert.deepEqual(todayMeetings(meetings, Date.parse('2026-11-29T16:59:00Z')), []);
});

test('hitung mundur dibulatkan ke menit dan jam', () => {
  assert.equal(countdown(45 * 60_000), '45 menit lagi');
  assert.equal(countdown(59 * 60_000 + 1), '1 jam lagi');
  assert.equal(countdown(150 * 60_000), '2 jam lagi');
});
