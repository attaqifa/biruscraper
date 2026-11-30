import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarReader, candidateTime } from '../src/deadlines.ts';
import { MOODLE } from '../src/campus.ts';
import { group, type Task } from '../web/app/model.ts';

test('tanggal mengikuti kalender tugas yang sama, termasuk tengah malam WIB', async () => {
  const raw = 'Selasa, 1 Desember 2026, 00.05';
  const iso = '2026-11-30T17:05:00.000Z';
  const epoch = Date.parse(iso) / 1000;
  let reads = 0;
  const lookup = calendarReader(async url => {
    reads++;
    return { url: new URL(url), body: '<div data-event-id="9"><a href="/mod/assign/view.php?id=4">Tugas</a>' +
      '<a href="' + MOODLE + '/calendar/view.php?view=day&time=' + epoch + '">Hari</a></div>' };
  });
  assert.equal(await lookup('4', raw), iso);
  assert.equal(await lookup('4', raw, 'quiz'), null);
  assert.equal(await lookup('5', raw), null);
  assert.equal(await lookup('4', 'Tuesday, 1 December 2026, 12:06 AM'), null);
  assert.equal(reads, 1);
  assert.equal(candidateTime('31 Februari 2026, 08.00'), null);
  const task = { due_at: iso, due_text: raw } as Task;
  assert.equal(group(task, Date.parse('2026-11-30T16:59:59Z')), 2);
  assert.equal(group(task, Date.parse('2026-11-30T17:00:00Z')), 1);
  assert.equal(group(task, Date.parse('2026-11-30T17:06:00Z')), 0);
  assert.equal(group({ ...task, due_at: null }, epoch * 1000), 4);
  assert.equal(group({ ...task, due_text: null, due_at: null }, epoch * 1000), 5);
});
