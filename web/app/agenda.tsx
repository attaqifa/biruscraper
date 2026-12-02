'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, BookOpen, CalendarDays, Check, ChevronDown, CircleAlert, Clock3, ListFilter, RefreshCw, Search } from 'lucide-react';
import { group, groups, stamp, submissionLabels, type Snapshot, type Task } from './model';
import { WeeklySchedule } from './weekly-schedule';
import { QuizAgenda } from './quiz-agenda';
import { AcademicCalendar } from './academic-calendar';
import { TaskDetail } from './task-detail';

const states = { complete: 'Sudah diperiksa', partial: 'Terbaca sebagian', failed: 'Belum berhasil diperiksa', unlinked: 'LMS belum tertaut' };
const syncLabels = { idle: 'Menunggu pembaruan pertama', queued: 'Menunggu giliran', running: 'Sedang membaca kelas', complete: 'Pembaruan selesai', partial: 'Sebagian data tertunda', failed: 'Pembaruan terhenti' };
function TaskRow({ task, course, openSettings }: { task: Task; course: string; openSettings?: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const grading = task.grading_text;
  const grade = grading?.toLowerCase() === 'not graded' ? 'Belum dinilai' : grading?.toLowerCase() === 'graded' ? 'Sudah dinilai' : grading;
  const href = 'https://lmsslc.polinema.ac.id/mod/assign/view.php?id=' + encodeURIComponent(task.id);
  return <li className="task"><div><a href={href} target="_blank" rel="noreferrer" className="task-title">{task.title}<ArrowUpRight size={15}/></a>
    <small>{course}</small></div><div className="deadline">{task.due_at ? stamp(task.due_at) : task.due_text ?? 'Tanpa tenggat tercantum'}
      {task.due_text && !task.due_at && <small>Tenggat perlu diperiksa</small>}</div>
    <div><span className={'status ' + task.submission}>{task.submission === 'submitted' && <Check size={13}/>} {submissionLabels[task.submission]}</span>
      {grade && <small>{grade}</small>}
      <button type="button" className="task-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        Detail tugas <ChevronDown aria-hidden="true" size={14}/>
      </button></div>{expanded && <TaskDetail task={task} href={href} openSettings={openSettings}/>}</li>;
}

export function Agenda({ data, openSettings, refresh, disabled, retry }: { data: Snapshot; openSettings: () => void; refresh: () => void; disabled: boolean; retry: boolean }) {
  const [all, setAll] = useState(false);
  const [query, search] = useState('');
  const [course, filterCourse] = useState('');
  const [status, filterStatus] = useState('');
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const tick = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(tick); }, []);
  const names = new Map(data.courses.map(c => [c.course_key, c.name]));
  const attention = (t: Task) => t.submission === 'not_submitted' || t.submission === 'draft';
  const filtered = data.assignments.filter(t => (!course || t.course_key === course) && (all
    ? (!status || t.submission === status) && t.title.toLocaleLowerCase('id').includes(query.trim().toLocaleLowerCase('id'))
    : attention(t))).sort((a, b) => (a.due_at ?? 'z').localeCompare(b.due_at ?? 'z') || a.title.localeCompare(b.title, 'id'));
  const { account } = data;
  const connected = account.connection === 'connected';
  const working = account.sync === 'running' || account.sync === 'queued';
  const started = !!account.last_complete_at || data.courses.some(c => c.state === 'complete');
  const attemptStart = account.last_attempt_at ? Date.parse(account.last_attempt_at) : null;
  const completed = account.sync === 'running' && attemptStart !== null
    ? data.courses.filter(c => c.state === 'complete' && Date.parse(c.checked_at) >= attemptStart).length : 0;
  const row = (t: Task) => <TaskRow key={t.id} task={t} course={names.get(t.course_key) ?? 'Mata kuliah'}
    openSettings={connected ? undefined : openSettings}/>;
  const reset = () => { filterCourse(''); filterStatus(''); search(''); };
  const day = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'long', weekday: 'long' }).format(now);
  return <div className="agenda"><div className="date"><CalendarDays size={16}/>{day}</div>
    <div className="page-heading"><div><h1>Agenda saya</h1><p>{account.last_complete_at ? 'Pembaruan tugas terakhir ' + stamp(account.last_complete_at) : 'Belum ada pembaruan tugas lengkap.'}</p></div>
      <button className="primary" disabled={disabled && connected} onClick={connected ? refresh : openSettings}>{connected ? <RefreshCw size={16}/> : <BookOpen size={16}/>}
        {connected ? retry ? 'Coba perbarui lagi' : working ? 'Memperbarui…' : 'Perbarui sekarang' : account.connection === 'reconnect' ? 'Hubungkan kembali' : 'Aktifkan sinkronisasi'}</button></div>
    {(working || account.sync === 'partial' || account.sync === 'failed' || account.connection === 'reconnect') && <div role="status" className="notice"><Clock3 size={17}/><span>{syncLabels[account.sync]}. {working && completed > 0 && completed + ' kelas selesai diperiksa.'} {account.sync === 'partial' && 'Periksa rincian di agenda.'} {account.connection === 'reconnect' && 'Hubungkan kembali akun SIAKAD.'}</span></div>}
    <WeeklySchedule schedule={data.schedule} now={now} connected={connected} working={working}/>
    <AcademicCalendar now={now}/>
    <div className="workspace"><div className="list-pane">
      <QuizAgenda quizzes={data.quizzes} courses={data.courses} connected={connected} working={working} now={now}/>
      <section aria-label="Daftar tugas"><div className="tabs">
      <button aria-pressed={!all} onClick={() => setAll(false)}>Perlu dicek</button><button aria-pressed={all} onClick={() => setAll(true)}>Semua tugas {started && <span>{data.assignments.length}</span>}</button></div>
      {all && <div className="filters"><label className="search"><Search size={17}/><input aria-label="Cari judul tugas" value={query} onChange={e => search(e.target.value)} placeholder="Cari judul tugas"/></label>
        <select aria-label="Filter status pengumpulan" value={status} onChange={e => filterStatus(e.target.value)}><option value="">Semua status</option>{Object.entries(submissionLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>}
      <label className="mobile-course">Mata kuliah<select value={course} onChange={e => filterCourse(e.target.value)}><option value="">Semua mata kuliah</option>{data.courses.map(c => <option key={c.course_key} value={c.course_key}>{c.name}</option>)}</select></label>
      {course && <button className="clear-filter" onClick={() => filterCourse('')}>Hapus filter · {names.get(course)}</button>}
      {filtered.length ? all ? <ul className="rows">{filtered.map(row)}</ul> : [0,1,2,3,4,5].map(n => {
        const items = filtered.filter(t => group(t, now) === n);
        if (!items.length) return null;
        const heading = <>{groups[n]}<span>{items.length}</span></>;
        return n === 0 ? <details key={n} className="overdue"><summary><CircleAlert size={16}/>{heading}<ChevronDown size={16}/></summary><ul className="rows">{items.map(row)}</ul></details> :
          <section key={n} className="day-group"><h2>{heading}</h2><ul className="rows">{items.map(row)}</ul></section>;
      }) : <div className="empty"><BookOpen/><h2>{!started ? 'Menunggu data tugas' : all ? 'Tidak ada tugas yang cocok' : 'Tidak ada tugas yang perlu dicek pada data ini'}</h2>
        <p>{!connected && !started ? 'Aktifkan sinkronisasi untuk membaca tugas pertama dari Moodle.' : !started ? 'Daftar muncul setelah kelas berhasil diperiksa.' : all ? 'Coba ubah pencarian atau filter mata kuliah.' : 'Buka semua tugas untuk memeriksa status pengumpulan lainnya.'}</p>
        {started && <button onClick={() => { reset(); setAll(true); }}>{all ? 'Reset filter' : 'Lihat semua tugas'}</button>}</div>}
    </section></div><aside><div className="aside-heading"><BookOpen/><h2>Mata kuliah</h2></div>
      {data.courses.length ? <><button className="course-filter" aria-pressed={!course} onClick={() => filterCourse('')}><ListFilter size={16}/>Semua mata kuliah</button>
      <ul className="courses">{data.courses.map(c => <li key={c.course_key}><button aria-pressed={course === c.course_key} onClick={() => filterCourse(c.course_key)}>
        <strong>{c.name}</strong><small>{states[c.state]}</small>{c.state !== 'complete' && c.last_complete_at && <small>Terakhir lengkap {stamp(c.last_complete_at)}</small>}</button></li>)}</ul></> :
      <p>Kelas muncul setelah pembaruan pertama.</p>}</aside></div></div>;
}
