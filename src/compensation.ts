import type { TermAttendance } from './academics.ts';

// Durations are printed the way SIAKAD prints them (3:0, 1:20), minus the ":0" when nothing is left over: 180 shows
// as 3 and 200 as 3:20. The minutes are not zero-padded, like the campus site, so a number here matches what a
// student reads there. Kompen is the same unit, just multiplied.
export function clock(minutes: number) {
  const rest = minutes % 60;
  return Math.floor(minutes / 60) + (rest ? ':' + rest : '');
}

// One ticked course, as the owner's snapshot returns it. `paid_term` is the active semester when it was ticked;
// ticks saved before it existed have none and count as paid in the semester right after the alpa.
export type CompensationCheck = { term: string; title: string; done_at: string; paid_term?: string | null };
export type CompensationItem = {
  title: string; unexcused: number; factor: number; due: number; done_at: string | null; paid_term: string | null;
};
// `upcoming` is the active semester: its alpa only becomes kompen next semester, so `due` is a forecast.
// `late` counts the semesters an unpaid kompen has already doubled past the first 2×.
export type Compensation = {
  term: string; items: CompensationItem[]; due: number; remaining: number; upcoming: boolean; late: number;
};

// Alpa is paid back 2× in the next semester, and every further semester it stays unpaid doubles it again.
export const compensationFactor = (semesters: number) => 2 ** Math.max(1, semesters);

// The kompen for the alpa of `terms[index]`, priced as of the active (last) semester. Terms are regular semesters,
// oldest first, so an index difference is the number of semesters that passed.
export function compensation(terms: TermAttendance[], index: number, checks: CompensationCheck[]): Compensation | null {
  const term = terms[index];
  if (!term) return null;
  const elapsed = terms.length - 1 - index;
  const done = new Map(checks.filter(check => check.term === term.term).map(check => [check.title, check]));
  const items = term.courses.filter(course => course.unexcused > 0).map(course => {
    const check = done.get(course.title);
    const paidIndex = check?.paid_term ? terms.findIndex(t => t.term === check.paid_term) : -1;
    // A paid kompen keeps the price of the semester it was paid in.
    const factor = compensationFactor(check ? (paidIndex > index ? paidIndex - index : 1) : elapsed);
    return { title: course.title, unexcused: course.unexcused, factor, due: course.unexcused * factor,
      done_at: check?.done_at ?? null, paid_term: check ? check.paid_term ?? terms[index + 1]?.term ?? null : null };
  });
  const sum = (list: CompensationItem[]) => list.reduce((total, item) => total + item.due, 0);
  return { term: term.term, items, due: sum(items), remaining: sum(items.filter(item => !item.done_at)),
    upcoming: elapsed === 0, late: Math.max(0, elapsed - 1) };
}

// Everything owed in the active semester: unpaid kompen from every earlier semester, at today's price.
export function compensationOwed(terms: TermAttendance[], checks: CompensationCheck[]) {
  const lists = terms.slice(0, -1).map((_, index) => compensation(terms, index, checks)!).filter(list => list.due > 0);
  const remaining = lists.reduce((total, list) => total + list.remaining, 0);
  return { lists, remaining, due: lists.reduce((total, list) => total + list.due, 0), next: remaining * 2 };
}
