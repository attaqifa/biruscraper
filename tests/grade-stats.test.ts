import assert from 'node:assert/strict';
import test from 'node:test';
import { distribution, lowestLetterFor, nextPredicate, predicate, projectIpk, requiredIps, termSummaries, termsToReach, totals,
  weakCourses, type GradeCourse, type Grades } from '../src/grade-stats.ts';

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

test('IPK setelah satu semester lagi dihitung dari IPS dan SKS semester depan', () => {
  const current = totals(grades); // 13 SKS, bobot 37, IPK 2,85
  assert.equal(projectIpk(current, 20, 3.5), 3.24); // (37 + 70) / 33
  assert.equal(projectIpk(current, 20, 0), 1.12); // (37 + 0) / 33
  assert.equal(projectIpk({ credits: 0, weight: 0 }, 18, 3), 3);
  assert.equal(projectIpk(current, 0, 3), null);
  assert.equal(projectIpk(current, 20, 4.5), null);
  assert.equal(projectIpk(current, 20, NaN), null);
});

test('nilai D dan E terbit didaftar, kecuali yang sudah diulang dengan nilai lebih baik', () => {
  assert.deepEqual(weakCourses(grades), [{ term: '2025/2026 Genap', title: 'Statistika', letter: 'E', credits: 2 }]);
  const retaken: Grades = { official_ipk: null, terms: [...grades.terms,
    { term: '2026/2027 Genap', official_ips: null, courses: [course('statistika ', 2, 'C'), course('Fisika', 3, 'd')] }] };
  assert.deepEqual(weakCourses(retaken), [{ term: '2026/2027 Genap', title: 'Fisika', letter: 'D', credits: 3 }]);
  assert.deepEqual(weakCourses({ official_ipk: null, terms: [] }), []);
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
