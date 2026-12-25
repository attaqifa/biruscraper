import type { WeeklySchedule } from '../../src/schedule.ts';
import type { Quiz } from '../../src/quizzes.ts';
import type { Attendance, Krs } from '../../src/academics.ts';
import type { Grades } from '../../src/grade-stats.ts';
import type { CompensationCheck } from '../../src/compensation.ts';

// One status vocabulary for tasks and quizzes: chips, filters, and the course library all read from here.
export const statusLabels = {
  submitted: 'Sudah dikirim', not_submitted: 'Belum dikirim', draft: 'Draf', in_progress: 'Sedang dikerjakan', unknown: 'Status belum diketahui',
  marked: 'Ditandai selesai',
};
// `submission` is what Moodle says; `marked_at` is the member's own tick for work handed in elsewhere.
export type Task = { id: string; course_key: string; title: string; submission: 'submitted' | 'not_submitted' | 'draft' | 'unknown';
  grading_text: string | null; due_text: string | null; due_at?: string | null; checked_at: string; marked_at?: string | null };
// Moodle wins once it reports a submission; until then the member's tick counts as done.
export const taskStatus = (task: Pick<Task, 'submission' | 'marked_at'>) =>
  task.marked_at && task.submission !== 'submitted' ? 'marked' as const : task.submission;
export const isDone = (status: string) => status === 'submitted' || status === 'marked';
export type Course = { course_key: string; name: string; state: 'complete' | 'partial' | 'failed' | 'unlinked';
  checked_at: string; last_complete_at: string | null; quiz_scan_complete?: boolean | null };
export type Snapshot = { account: { connection: 'connected' | 'reconnect' | 'disconnected';
  sync: 'idle' | 'queued' | 'running' | 'complete' | 'partial' | 'failed'; last_complete_at: string | null; last_attempt_at: string | null };
  courses: Course[]; assignments: Task[]; schedule?: ScheduleSnapshot | null; quizzes?: AgendaQuiz[];
  academics?: { attendance?: AcademicSnapshot<Attendance>; krs?: AcademicSnapshot<Krs>; grades?: AcademicSnapshot<Grades> } | null;
  compensation?: CompensationCheck[] };
export type AcademicSnapshot<T> = { data: T | null; checked_at: string | null; failed: boolean };
export type AgendaQuiz = Quiz & { course_key: string };
export type ScheduleSnapshot = { week: WeeklySchedule | null; checked_at: string | null; failed: boolean };

const clock = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const stamp = (iso: string) => clock.format(new Date(iso)) + ' WIB';
const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;
const wibOffset = 7 * 60 * minuteMs;
const wibDay = (ms: number) => Math.floor((ms + wibOffset) / dayMs);
export const wibDate = (ms: number) => new Date(wibDay(ms) * dayMs).toISOString().slice(0, 10);

const wibWeekday = (day: number) => (new Date(day * dayMs).getUTCDay() + 6) % 7 + 1;
const clockTime = (day: number, hhmm: string) => {
  const [hour, minute] = hhmm.split(':').map(Number);
  return day * dayMs - wibOffset + (hour * 60 + minute) * minuteMs;
};

export function todayMeetings(meetings: WeeklySchedule['meetings'], now: number) {
  const today = wibDay(now);
  return meetings.filter(meeting => meeting.weekday === wibWeekday(today))
    .map(meeting => ({ meeting, start: clockTime(today, meeting.starts_at), end: clockTime(today, meeting.ends_at) }));
}

// The next seven days in order, starting today. Days without classes are left out, except today.
export function weekAhead(meetings: WeeklySchedule['meetings'], now: number) {
  const today = wibDay(now);
  return [0, 1, 2, 3, 4, 5, 6].map(daysAway => {
    const day = today + daysAway;
    return { daysAway, at: day * dayMs - wibOffset, date: new Date(day * dayMs).toISOString().slice(0, 10),
      meetings: meetings.filter(meeting => meeting.weekday === wibWeekday(day))
        .map(meeting => ({ meeting, start: clockTime(day, meeting.starts_at), end: clockTime(day, meeting.ends_at) }))
        .sort((a, b) => a.start - b.start) };
  }).filter(day => day.daysAway === 0 || day.meetings.length > 0);
}

export function countdown(ms: number) {
  const minutes = Math.ceil(ms / minuteMs);
  return minutes < 60 ? minutes + ' menit lagi' : Math.floor(minutes / 60) + ' jam lagi';
}

export function nextMeeting(meetings: WeeklySchedule['meetings'], now: number) {
  const today = wibDay(now);
  const weekday = wibWeekday(today);
  let next: { meeting: WeeklySchedule['meetings'][number]; start: number; daysAway: number } | null = null;
  for (const meeting of meetings) {
    let daysAway = (meeting.weekday - weekday + 7) % 7;
    let start = clockTime(today + daysAway, meeting.starts_at);
    if (start < now) {
      start += 7 * dayMs;
      daysAway += 7;
    }
    if (!next || start < next.start) next = { meeting, start, daysAway };
  }
  return next;
}

// One colour per course across Agenda, Materi, and Akademik. Courses arrive sorted by name, so each keeps its colour
// for the semester; SIAKAD class titles are matched to Moodle course names loosely.
export const toneCount = 8;
const plainName = (name: string) => name.toLocaleLowerCase('id').replace(/[^a-z0-9]+/g, ' ').trim();
export function courseTones(courses: Pick<Course, 'course_key' | 'name'>[]) {
  const keys = new Map(courses.map((course, index) => [course.course_key, index % toneCount]));
  const names = courses.map(course => plainName(course.name));
  return {
    key: (key: string) => keys.get(key),
    title(title: string) {
      const name = plainName(title);
      if (!name) return undefined;
      let index = names.indexOf(name);
      if (index < 0) index = names.findIndex(other => !!other && (name.includes(other) || other.includes(name)));
      return index < 0 ? undefined : index % toneCount;
    },
  };
}
export type CourseTones = ReturnType<typeof courseTones>;

export const groups = ['Lewat tenggat', 'Hari ini', '7 hari ke depan', 'Setelah 7 hari', 'Tanggal tenggat belum terbaca', 'Tanpa tenggat tercantum'];
export function group(task: Pick<Task, 'due_at' | 'due_text'>, now: number) {
  if (!task.due_at || !Number.isFinite(Date.parse(task.due_at))) return task.due_text ? 4 : 5;
  const due = Date.parse(task.due_at);
  if (due < now) return 0;
  const days = wibDay(due) - wibDay(now);
  return days === 0 ? 1 : days <= 7 ? 2 : 3;
}
