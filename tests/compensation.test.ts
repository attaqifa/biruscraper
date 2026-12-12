import assert from 'node:assert/strict';
import test from 'node:test';
import { clock, compensation, compensationFactor, compensationOwed } from '../src/compensation.ts';

const course = (title: string, unexcused: number) => ({ title, unexcused, excused: 0, sick: 0 });
const terms = [
  { term: '2025/2026 Ganjil', courses: [course('Algoritma', 30)] },
  { term: '2025/2026 Genap', courses: [course('Basis Data', 50), course('Jaringan Komputer', 60), course('Matematika', 0)] },
  { term: '2026/2027 Ganjil', courses: [course('Pemrograman Web', 20)] },
];

test('kompen 2× di semester berikutnya dan berlipat 2× lagi tiap semester belum lunas', () => {
  assert.equal(compensationFactor(0), 2);
  assert.equal(compensationFactor(1), 2);
  assert.equal(compensationFactor(2), 4);
  assert.equal(compensationFactor(3), 8);
  // Alpa two semesters ago, still unpaid: 30 × 4.
  assert.deepEqual(compensation(terms, 0, [])?.items, [
    { title: 'Algoritma', unexcused: 30, factor: 4, due: 120, done_at: null, paid_term: null },
  ]);
  assert.equal(compensation(terms, 0, [])?.late, 1);
  // The active semester only forecasts next semester's 2×.
  assert.deepEqual(compensation(terms, 2, []), { term: '2026/2027 Ganjil', upcoming: true, late: 0, due: 40, remaining: 40,
    items: [{ title: 'Pemrograman Web', unexcused: 20, factor: 2, due: 40, done_at: null, paid_term: null }] });
});

test('kompen lunas memakai harga semester saat dilunasi', () => {
  const list = compensation(terms, 0, [
    { term: '2025/2026 Ganjil', title: 'Algoritma', done_at: '2026-03-01T03:00:00Z', paid_term: '2025/2026 Genap' },
  ]);
  assert.deepEqual(list?.items[0], { title: 'Algoritma', unexcused: 30, factor: 2, due: 60,
    done_at: '2026-03-01T03:00:00Z', paid_term: '2025/2026 Genap' });
  assert.equal(list?.remaining, 0);
  // A tick from before paid_term existed counts as paid in the next semester.
  const legacy = compensation(terms, 1, [{ term: '2025/2026 Genap', title: 'Basis Data', done_at: '2026-10-01T03:00:00Z' }]);
  assert.deepEqual(legacy?.items.map(item => [item.title, item.factor, item.paid_term]),
    [['Basis Data', 2, '2026/2027 Ganjil'], ['Jaringan Komputer', 2, null]]);
  assert.equal(legacy?.remaining, 120);
  // Another term's tick never counts.
  assert.equal(compensation(terms, 1, [{ term: '2024/2025 Genap', title: 'Basis Data', done_at: 'x' }])?.remaining, 220);
  assert.equal(compensation(terms, 9, []), null);
});

test('total kompen semester ini menjumlahkan semua semester lama yang belum lunas', () => {
  const owed = compensationOwed(terms, [{ term: '2025/2026 Genap', title: 'Basis Data', done_at: 'x', paid_term: '2026/2027 Ganjil' }]);
  assert.deepEqual(owed.lists.map(list => [list.term, list.remaining]), [['2025/2026 Ganjil', 120], ['2025/2026 Genap', 120]]);
  assert.deepEqual([owed.remaining, owed.due, owed.next], [240, 340, 480]);
  assert.deepEqual(compensationOwed([terms[2]], []), { lists: [], remaining: 0, due: 0, next: 0 });
});

test('durasi ditulis seperti SIAKAD, tanpa :0 di belakang', () => {
  // SIAKAD prints 3:0, 1:0 and 0:0; the same minutes are shown here as 3, 1 and 0.
  assert.deepEqual([180, 60, 0].map(clock), ['3', '1', '0']);
  // A remainder keeps SIAKAD's H:M shape, minutes unpadded.
  assert.deepEqual([200, 80, 65, 725].map(clock), ['3:20', '1:20', '1:5', '12:5']);
  assert.equal(clock(360), '6');
});
