import type { AgendaQuiz, Task } from './model';

const availabilityLabels = { upcoming: 'Belum dibuka', open: 'Sedang dibuka', closed: 'Sudah ditutup', unknown: 'Akses perlu dicek' };
export const attemptLabels = { submitted: 'Sudah dikerjakan', in_progress: 'Sedang dikerjakan',
  not_submitted: 'Belum dikirim', unknown: 'Status belum diketahui' };

export function quizActivity(quiz: AgendaQuiz, now: number) {
  let access = quiz.availability;
  if (quiz.closes_at && Date.parse(quiz.closes_at) <= now) access = 'closed';
  else if (access === 'upcoming' && quiz.opens_at && Date.parse(quiz.opens_at) <= now) access = 'unknown';
  const upcoming = access === 'upcoming';
  return {
    kind: 'quiz' as const, source: quiz, status: quiz.attempt,
    due_at: upcoming ? quiz.opens_at : quiz.closes_at, due_text: upcoming ? quiz.opens_text : quiz.closes_text,
    timing: upcoming ? 'Buka' : 'Tutup', access: availabilityLabels[access],
    archived: access === 'closed' || quiz.attempt === 'submitted',
  };
}

export function taskActivity(task: Task) {
  return {
    kind: 'task' as const, source: task, status: task.submission, due_at: task.due_at, due_text: task.due_text,
    timing: 'Kumpulkan sebelum', archived: task.submission === 'submitted',
  };
}

export type Activity = ReturnType<typeof quizActivity> | ReturnType<typeof taskActivity>;
