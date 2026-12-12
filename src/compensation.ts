import type { TermAttendance } from './academics.ts';

// One ticked course, as the owner's snapshot returns it.
export type CompensationCheck = { term: string; title: string; done_at: string };
export type CompensationItem = { title: string; unexcused: number; due: number; done_at: string | null };
export type Compensation = { term: string; items: CompensationItem[]; due: number; remaining: number };

// Every minute of alpa is paid back twice over in the next semester.
export const COMPENSATION_FACTOR = 2;

// Minutes of kompen owed for `unexcused` minutes of alpa in the previous semester.
export function compensationDue(unexcused: number): number {
  return Math.max(0, unexcused) * COMPENSATION_FACTOR;
}

// The checklist for this semester: one row per course with alpa last semester. A tick belongs to that
// semester's term, so it never carries over to the next year's list for a course with the same title.
export function compensation(previous: TermAttendance | null | undefined, checks: CompensationCheck[]): Compensation | null {
  if (!previous) return null;
  const done = new Map(checks.filter(check => check.term === previous.term).map(check => [check.title, check.done_at]));
  const items = previous.courses.filter(course => course.unexcused > 0).map(course => ({
    title: course.title, unexcused: course.unexcused, due: compensationDue(course.unexcused), done_at: done.get(course.title) ?? null,
  }));
  const due = items.reduce((sum, item) => sum + item.due, 0);
  return { term: previous.term, items, due, remaining: items.reduce((sum, item) => sum + (item.done_at ? 0 : item.due), 0) };
}
