import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { stamp, type AgendaQuiz, type Course } from './model';

const availabilityLabels = { upcoming: 'Belum dibuka', open: 'Sedang dibuka', closed: 'Sudah ditutup', unknown: 'Akses perlu dicek' };
const attemptLabels = { submitted: 'Sudah dikerjakan', in_progress: 'Sedang dikerjakan',
  not_submitted: 'Belum dikirim', unknown: 'Status belum diketahui' };

function availability(quiz: AgendaQuiz, now: number) {
  if (quiz.closes_at && Date.parse(quiz.closes_at) <= now) return 'closed';
  if (quiz.availability === 'upcoming' && quiz.opens_at && Date.parse(quiz.opens_at) <= now) return 'unknown';
  return quiz.availability;
}

function QuizTime({ label, time, raw }: { label: string; time: string | null; raw: string | null }) {
  if (!time && !raw) return null;
  return <div><strong>{label}</strong> {time ? <time dateTime={time}>{stamp(time)}</time> : <>{raw} <small>Waktu Moodle</small></>}</div>;
}

function QuizRow({ quiz, access, course }: { quiz: AgendaQuiz; access: keyof typeof availabilityLabels; course?: string }) {
  const href = 'https://lmsslc.polinema.ac.id/mod/quiz/view.php?id=' + encodeURIComponent(quiz.id);
  return <li className="task quiz-row">
    <div>
      <a className="task-title" href={href} target="_blank" rel="noreferrer">{quiz.title}<ArrowUpRight size={15} aria-hidden="true"/></a>
      {course && <small>{course}</small>}
    </div>
    <div className="deadline quiz-times">
      <QuizTime label="Buka" time={quiz.opens_at} raw={quiz.opens_text}/>
      <QuizTime label="Tutup" time={quiz.closes_at} raw={quiz.closes_text}/>
      {!quiz.opens_text && !quiz.opens_at && !quiz.closes_text && !quiz.closes_at && <small>Jam buka dan tutup belum terbaca.</small>}
    </div>
    <div>
      <span className={access === 'open' ? 'status quiz-open' : 'status'}>{availabilityLabels[access]}</span>
      <small>{attemptLabels[quiz.attempt]}</small>
    </div>
  </li>;
}

export function QuizAgenda({ quizzes, courses, connected, working, now }: {
  quizzes?: AgendaQuiz[]; courses: Course[]; connected: boolean; working: boolean; now: number;
}) {
  const names = new Map(courses.map(course => [course.course_key, course.name]));
  const incomplete = courses.some(course => course.quiz_scan_complete === false || course.state === 'failed');
  const checked = courses.some(course => course.quiz_scan_complete === true);
  const items = (quizzes ?? []).map(quiz => ({ quiz, access: availability(quiz, now) }));
  const active = items.filter(item => item.access !== 'closed').sort((a, b) => {
    const time = ({ quiz, access }: typeof a) => (access === 'upcoming' ? quiz.opens_at : quiz.closes_at) ?? 'z';
    return time(a).localeCompare(time(b)) || a.quiz.title.localeCompare(b.quiz.title, 'id');
  });
  const closed = items.filter(item => item.access === 'closed').sort((a, b) =>
    (b.quiz.closes_at ?? '').localeCompare(a.quiz.closes_at ?? '') || a.quiz.title.localeCompare(b.quiz.title, 'id'));
  const row = ({ quiz, access }: (typeof items)[number]) => <QuizRow key={quiz.id} quiz={quiz} access={access}
    course={names.get(quiz.course_key)}/>;
  const empty = working && !checked ? 'Sedang memeriksa kuis di Moodle.'
    : closed.length ? 'Belum ada kuis yang sedang atau akan dibuka pada data ini.'
      : checked ? 'Belum ada kuis pada kelas yang sudah diperiksa.'
        : connected ? 'Perbarui agenda untuk mengambil kuis dari Moodle.' : 'Aktifkan sinkronisasi untuk melihat kuis.';

  return <section className="quiz-agenda" aria-labelledby="quiz-heading">
    <h2 id="quiz-heading">Kuis Moodle</h2>
    {incomplete && <p className="quiz-note">Sebagian kuis belum berhasil diperiksa.</p>}
    {active.length ? <ul className="rows">{active.map(row)}</ul>
      : (!incomplete || closed.length > 0) && <p className="quiz-note">{empty}</p>}
    {!!closed.length && <details className="quiz-history">
      <summary>Kuis yang sudah ditutup <ChevronDown size={16} aria-hidden="true"/></summary>
      <ul className="rows">{closed.map(row)}</ul>
    </details>}
  </section>;
}
