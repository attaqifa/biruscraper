import assert from 'node:assert/strict';
import test from 'node:test';
import { courseTones, toneCount } from '../web/app/model.ts';

const names = ['Basis Data Lanjut', 'Bahasa Inggris 3', 'Desain Antarmuka', 'Jaringan Komputer', 'Kecerdasan Buatan',
  'Matematika Diskrit', 'Pemrograman Web Lanjut', 'Rekayasa Perangkat Lunak', 'Sistem Operasi'];
const tones = courseTones(names.map((name, index) => ({ course_key: 'moodle:' + (index + 1), name })));

test('warna mata kuliah mengikuti urutan dan berulang setelah semua warna terpakai', () => {
  assert.equal(toneCount, 8);
  assert.equal(tones.key('moodle:1'), 0);
  assert.equal(tones.key('moodle:8'), 7);
  assert.equal(tones.key('moodle:9'), 0);
  assert.equal(tones.key('moodle:99'), undefined);
});

test('judul kelas SIAKAD dicocokkan ke mata kuliah Moodle tanpa peka huruf dan tanda baca', () => {
  assert.equal(tones.title('JARINGAN KOMPUTER'), 3);
  assert.equal(tones.title('Desain  Antarmuka.'), 2);
  assert.equal(tones.title('Praktikum Basis Data Lanjut'), 0);
  assert.equal(tones.title('Pemrograman Web'), 6);
});

test('judul kosong atau tidak dikenal tidak diberi warna', () => {
  assert.equal(tones.title(''), undefined);
  assert.equal(tones.title(' — '), undefined);
  assert.equal(tones.title('Kewarganegaraan'), undefined);
});
