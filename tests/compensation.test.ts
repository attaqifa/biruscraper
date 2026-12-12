import assert from 'node:assert/strict';
import test from 'node:test';
import { compensation, compensationDue } from '../src/compensation.ts';

const previous = { term: '2025/2026 Genap', courses: [
  { title: 'Basis Data', unexcused: 100, excused: 0, sick: 50 },
  { title: 'Jaringan Komputer', unexcused: 50, excused: 0, sick: 0 },
  { title: 'Matematika', unexcused: 0, excused: 100, sick: 0 },
] };

test('alpa semester lalu dilipatgandakan menjadi kompen', () => {
  assert.equal(compensationDue(0), 0);
  assert.equal(compensationDue(50), 100);
  assert.equal(compensationDue(120), 240);
});

test('checklist kompen hanya memuat mata kuliah dengan alpa dan menghitung sisa', () => {
  const list = compensation(previous, [
    { term: '2025/2026 Genap', title: 'Basis Data', done_at: '2026-10-01T03:00:00Z' },
    // A tick from another term never counts for this list.
    { term: '2024/2025 Genap', title: 'Jaringan Komputer', done_at: '2025-10-01T03:00:00Z' },
  ]);
  assert.deepEqual(list, { term: '2025/2026 Genap', due: 300, remaining: 100, items: [
    { title: 'Basis Data', unexcused: 100, due: 200, done_at: '2026-10-01T03:00:00Z' },
    { title: 'Jaringan Komputer', unexcused: 50, due: 100, done_at: null },
  ] });
  assert.equal(compensation(null, []), null);
  assert.deepEqual(compensation({ term: 'X', courses: [] }, []), { term: 'X', items: [], due: 0, remaining: 0 });
});
