import assert from 'node:assert/strict';
import test from 'node:test';
import { distribution, improvable, lowestLetterFor, nextPredicate, predicate, requiredIps, termSummaries, termsToReach, totals,
  withLetters, type GradeCourse, type Grades } from '../src/grade-stats.ts';

const course = (title: string, credits: number, letter: string | null, points: number | null = null): GradeCourse =>
  ({ code: null, title, credits, letter, points });

const grades: Grades = { official_ipk: null, terms: [
  { term: '2025/2026 Ganjil', official_ips: null, courses: [course('Algoritma', 3, 'A'), course('Basis Data', 2, 'C')] },
  { term: '2025/2026 Genap', official_ips: null, courses: [course('Jaringan', 4, 'B+'), course('Statistika', 2, 'E')] },
  { term: '2026/2027 Ganjil', official_ips: null, courses: [course('Pemrograman Web', 3, null), course('Etika', 2, 'AB')] },
] };

test('IPS dan IPK berjalan dihitung dari bobot dan SKS, nilai belum terbit tidak dihitung', () => {
  const rows = termSummaries(grades);
  assert.deepEqual(rows.map(row => [row.ips, row.cumulative, row.change, row.pending]), [
    [3.2, 3.2, null, 0], // (4*3 + 2*2) / 5
    [2.33, 2.73, -0.87, 0], // (3.5*4 + 0*2) / 6; (16 + 14) / 11
    [3.5, 2.85, 1.17, 1], // only Etika is graded: (16 + 14 + 7) / 13
  ]);
  assert.deepEqual(totals(grades), { credits: 13, weight: 37, ipk: 2.85, official: null });
});

test('IPS resmi dari SIAKAD dipakai bila tercantum dan bobot halaman mengalahkan skala bawaan', () => {
  const official: Grades = { official_ipk: 3.1, terms: [{ term: 'X', official_ips: 3.9, courses: [course('A', 2, 'B', 3.25)] }] };
  const [row] = termSummaries(official);
  assert.equal(row.ips, 3.9);
  assert.equal(row.cumulative, 3.25);
  assert.equal(totals(official).official, 3.1);
});

test('sebaran huruf menyatukan ejaan AB dan B+ serta mengabaikan nilai yang belum terbit', () => {
  assert.deepEqual(distribution(grades), [
    { letter: 'A', courses: 1, credits: 3 }, { letter: 'B+', courses: 2, credits: 6 },
    { letter: 'C', courses: 1, credits: 2 }, { letter: 'E', courses: 1, credits: 2 },
  ]);
});

test('mata kuliah yang bisa diperbaiki diurutkan dari dampak terbesar dan menandai D dan E', () => {
  const rows = improvable(grades);
  // Total graded credits are 13: Statistika E 2 -> 2*4/13, Basis Data C 2 -> 2*2/13, Jaringan B+ 4 -> 4*0.5/13, Etika AB 2 -> 2*0.5/13.
  assert.deepEqual(rows.map(row => [row.title, row.letter, row.gain, row.weak]), [
    ['Statistika', 'E', 0.62, true], ['Basis Data', 'C', 0.31, false], ['Jaringan', 'B+', 0.15, false], ['Etika', 'B+', 0.08, false],
  ]);
  assert.deepEqual(rows[1].options, ['C+', 'B', 'B+', 'A']);
  assert.equal(rows.some(row => row.title === 'Algoritma' || row.title === 'Pemrograman Web'), false);
  assert.deepEqual(improvable({ official_ipk: null, terms: [] }), []);
});

test('IPK setelah perbaikan dihitung ulang dan nilai resmi dari halaman dilepas pada semester yang berubah', () => {
  const [, genap] = grades.terms;
  const key = '2025/2026 Genap|Statistika';
  const better = withLetters(grades, { [key]: 'B' });
  assert.equal(totals(better).ipk, 3.31); // (4*3 + 2*2 + 3.5*4 + 3*2 + 3.5*2) / 13 = 43 / 13
  assert.equal(totals(better).official, null);
  assert.equal(better.terms[1].courses[1].letter, 'B');
  assert.equal(totals(grades).ipk, 2.85); // the original stays untouched
  assert.equal(grades.terms[1], genap);
  // An unknown letter is ignored, and an empty change keeps the official figures.
  assert.equal(totals(withLetters(grades, { [key]: 'Z' })).ipk, 2.85);
  const official: Grades = { official_ipk: 3.1, terms: [{ term: 'X', official_ips: 3.9, courses: [course('A', 2, 'B')] }] };
  assert.equal(totals(withLetters(official, {})).official, 3.1);
  assert.equal(withLetters(official, { 'X|A': 'A' }).terms[0].official_ips, null);
});

test('predikat berikutnya, selisihnya, dan huruf yang cukup untuk suatu IPS', () => {
  assert.deepEqual(nextPredicate(2.5), { name: 'Memuaskan', min: 2.76, gap: 0.26 });
  assert.deepEqual(nextPredicate(2.85), { name: 'Sangat memuaskan', min: 3.01, gap: 0.16 });
  assert.deepEqual(nextPredicate(3.01), { name: 'Pujian', min: 3.51, gap: 0.5 });
  assert.equal(nextPredicate(3.51), null);
  assert.equal(nextPredicate(null), null);
  assert.deepEqual([4, 3.5, 3.2, 3, 2.1, 0.5, 0].map(lowestLetterFor), ['A', 'B+', 'B+', 'B', 'C+', 'D', 'E']);
  assert.equal(lowestLetterFor(4.2), null);
});

test('jumlah semester yang dibutuhkan untuk mencapai target IPK', () => {
  const current = { credits: 20, weight: 60 }; // IPK 3.00
  assert.equal(termsToReach(current, 2.5, 20), 0);
  assert.equal(termsToReach(current, 3.5, 20), 1); // (60 + 80) / 40 = 3.5 exactly
  assert.equal(termsToReach(current, 3.6, 20), 2); // one term gives 3.5, two give 3.67
  assert.equal(termsToReach(current, 3.9, 20), 9);
  assert.equal(termsToReach(current, 4, 20), null);
  assert.equal(termsToReach(current, 3.5, 20, 3.5), null); // an IPS equal to the target never lifts the average to it
  assert.equal(termsToReach(current, 3.2, 20, 3.5), 1); // (60 + 70) / 40 = 3.25
  assert.equal(termsToReach(current, 3.3, 20, 3.5), 2); // 3.25 after one term, 3.33 after two
  assert.equal(termsToReach(current, 3.5, 0), null);
});

test('IPS minimal untuk target IPK dibulatkan ke atas dan mengenali target yang mustahil', () => {
  const current = { credits: 20, weight: 60 }; // IPK 3.00
  assert.deepEqual(requiredIps(current, 3.25, 20), { state: 'possible', ips: 3.5 });
  assert.deepEqual(requiredIps(current, 3.1, 21), { state: 'possible', ips: 3.2 });
  // A target below the current IPK still needs a floor next term so the IPK does not drop under it.
  assert.deepEqual(requiredIps(current, 2.5, 20), { state: 'possible', ips: 2 });
  assert.deepEqual(requiredIps(current, 1.4, 20), { state: 'reached', ips: 0 });
  assert.equal(requiredIps(current, 3.9, 10).state, 'impossible');
  assert.equal(requiredIps(current, 3.5, 0).state, 'impossible');
});

test('predikat kelulusan mengikuti batas IPK', () => {
  assert.deepEqual([3.51, 3.5, 3.01, 2.76, 2.75, null].map(predicate),
    ['Pujian', 'Sangat memuaskan', 'Sangat memuaskan', 'Memuaskan', null, null]);
});
