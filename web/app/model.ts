export const submissionLabels = {
  submitted: 'Sudah dikumpulkan', not_submitted: 'Belum ada pengumpulan', draft: 'Draf', unknown: 'Status belum diketahui',
};
export type Task = { id: string; course_key: string; title: string; submission: keyof typeof submissionLabels;
  grading_text: string | null; due_text: string | null; due_at?: string | null; checked_at: string };
export type Course = { course_key: string; name: string; state: 'complete' | 'partial' | 'failed' | 'unlinked';
  checked_at: string; last_complete_at: string | null };
export type Snapshot = { account: { connection: 'connected' | 'reconnect' | 'disconnected';
  sync: 'idle' | 'queued' | 'running' | 'complete' | 'partial' | 'failed'; last_complete_at: string | null; last_attempt_at: string | null };
  courses: Course[]; assignments: Task[] };

const clock = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const stamp = (iso: string) => clock.format(new Date(iso)) + ' WIB';
export const groups = ['Lewat tenggat', 'Hari ini', '7 hari ke depan', 'Setelah 7 hari', 'Tenggat perlu diperiksa', 'Tanpa tenggat tercantum'];
export function group(task: Task, now: number) {
  if (!task.due_text) return 5;
  if (!task.due_at || !Number.isFinite(Date.parse(task.due_at))) return 4;
  const due = Date.parse(task.due_at);
  if (due < now) return 0;
  const day = (ms: number) => Math.floor((ms + 7 * 3600_000) / 86_400_000);
  const days = day(due) - day(now);
  return days === 0 ? 1 : days <= 7 ? 2 : 3;
}
