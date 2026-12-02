'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, BookOpen, CalendarDays, ChevronDown, Clock3, RefreshCw, Search } from 'lucide-react';
import { group, groups, stamp, submissionLabels, wibDate, type Snapshot } from './model';
import { WeeklySchedule, ScheduleDetails } from './weekly-schedule';
import { attemptLabels, quizActivity, taskActivity, type Activity } from './quiz-agenda';
import { AcademicCalendar } from './academic-calendar';
import { TaskDetail } from './task-detail';

const states = { complete: 'Sudah diperiksa', partial: 'Terbaca sebagian', failed: 'Belum berhasil diperiksa', unlinked: 'LMS belum tertaut' };
const syncLabels = { idle: 'Menunggu pembaruan pertama', queued: 'Menunggu giliran', running: 'Sedang membaca kelas', complete: 'Pembaruan selesai', partial: 'Sebagian data tertunda', failed: 'Pembaruan terhenti' };
const hours = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const day = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'long', weekday: 'long' });

function timeLabel(iso: string, now: number) {
  const ms = Date.parse(iso);
  return wibDate(ms) === wibDate(now) ? hours.format(ms) + ' WIB' : stamp(iso);
}

function ActivityRow({ item, course, now, openSettings }: {
  item: Activity; course: string; now: number; openSettings?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const task = item.kind === 'task' ? item.source : null;
  const quiz = item.kind === 'quiz' ? item.source : null;
  const href = 'https://lmsslc.polinema.ac.id/mod/' + (task ? 'assign' : 'quiz') + '/view.php?id=' + encodeURIComponent(item.source.id);
  const minutes = item.due_at ? Math.ceil((Date.parse(item.due_at) - now) / 60000) : 0;
  const urgent = !item.archived && item.timing !== 'Buka' && minutes > 0 && minutes <= 60;
  const grade = task?.grading_text;
  return <li className="task activity">
    <div><button className="task-title activity-title" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {item.source.title} <ChevronDown size={14} aria-hidden="true"/></button>
      <small>{task ? 'Tugas' : 'Kuis'} · {course}</small></div>
    <div className={'deadline' + (urgent ? ' urgent' : '')}>{item.due_at ? <>
      <small>{item.timing}</small><time dateTime={item.due_at}>{timeLabel(item.due_at, now)}</time>
      {urgent && <small>{minutes} menit lagi</small>}</> : item.due_text ? <>{item.due_text}<small>Waktu perlu diperiksa</small></> : 'Tanpa tenggat tercantum'}</div>
    <div><span className={'status ' + item.status}>{item.kind === 'task' ? submissionLabels[item.status] : attemptLabels[item.status]}</span>
      {item.kind === 'quiz' && <small>{item.access}</small>}
      {task?.submission === 'unknown' && <a className="verify-task" href={href} target="_blank" rel="noreferrer">Cek di Moodle ↗</a>}
      {grade && <small>{grade.toLowerCase() === 'not graded' ? 'Belum dinilai' : grade.toLowerCase() === 'graded' ? 'Sudah dinilai' : grade}</small>}</div>
    {expanded && task && <TaskDetail task={task} href={href} openSettings={openSettings}/>}
    {expanded && quiz && <div className="task-detail">
      <p>Buka · {quiz.opens_at ? stamp(quiz.opens_at) : quiz.opens_text ?? 'Waktu belum terbaca'}</p>
      <p>Tutup · {quiz.closes_at ? stamp(quiz.closes_at) : quiz.closes_text ?? 'Waktu belum terbaca'}</p>
      <div className="task-detail-footer"><small>Diperiksa {stamp(quiz.checked_at)}</small>
        <a href={href} target="_blank" rel="noreferrer">Buka di Moodle <ArrowUpRight size={14} aria-hidden="true"/></a></div></div>}
  </li>;
}

export function Agenda({ data, openSettings, refresh, disabled, retry }: { data: Snapshot; openSettings: () => void; refresh: () => void; disabled: boolean; retry: boolean }) {
  const [all, setAll] = useState(false);
  const [query, search] = useState('');
  const [course, filterCourse] = useState('');
  const [status, filterStatus] = useState('');
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const tick = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(tick); }, []);
  const { account, courses } = data;
  const names = new Map(courses.map(c => [c.course_key, c.name]));
  const connected = account.connection === 'connected';
  const working = account.sync === 'running' || account.sync === 'queued';
  const started = !!account.last_complete_at || courses.some(c => c.state === 'complete');
  const affected = courses.filter(c => c.state !== 'complete' || c.quiz_scan_complete === false);
  const activities: Activity[] = [...data.assignments.map(taskActivity), ...(data.quizzes ?? []).map(q => quizActivity(q, now))];
  const selected = activities.filter(item => !course || item.source.course_key === course);
  const unknown = selected.filter(item => item.kind === 'task' && item.status === 'unknown').length;
  const filtered = selected.filter(item => all
    ? (!status || item.status === status || (status === 'unverified_task' && item.kind === 'task' && item.status === 'unknown'))
      && item.source.title.toLocaleLowerCase('id').includes(query.trim().toLocaleLowerCase('id'))
    : !item.archived).sort((a, b) => (a.due_at ? Date.parse(a.due_at) : Infinity) - (b.due_at ? Date.parse(b.due_at) : Infinity)
      || a.source.title.localeCompare(b.source.title, 'id'));
  const attemptStart = account.last_attempt_at ? Date.parse(account.last_attempt_at) : null;
  const completed = account.sync === 'running' && attemptStart !== null
    ? courses.filter(c => c.state === 'complete' && Date.parse(c.checked_at) >= attemptStart).length : 0;
  const row = (item: Activity) => <ActivityRow key={item.kind + '-' + item.source.id} item={item} now={now}
    course={names.get(item.source.course_key) ?? 'Mata kuliah'} openSettings={connected ? undefined : openSettings}/>;
  const reset = () => { filterCourse(''); filterStatus(''); search(''); };
  return <div className="agenda"><div className="date"><CalendarDays size={16}/>{day.format(now)}</div>
    <div className="page-heading"><div><h1>Agenda saya</h1><p>{account.last_complete_at ? 'Terakhir diperbarui lengkap · ' + timeLabel(account.last_complete_at, now) : 'Belum ada pembaruan tugas lengkap.'}</p></div>
      <button className={connected ? 'agenda-refresh' : 'primary'} disabled={disabled && connected} onClick={connected ? refresh : openSettings}>{connected ? <RefreshCw size={16}/> : <BookOpen size={16}/>}
        <span>{connected ? retry ? 'Coba perbarui lagi' : working ? 'Memperbarui…' : 'Perbarui sekarang' : account.connection === 'reconnect' ? 'Hubungkan kembali' : 'Aktifkan sinkronisasi'}</span></button></div>
    {(working || account.sync === 'partial' || account.sync === 'failed' || account.connection === 'reconnect' || affected.length > 0) &&
      <div role="status" className="notice"><Clock3 size={17}/><span>{syncLabels[account.sync]}. {working && completed > 0 && completed + ' kelas selesai diperiksa.'}
      {affected.length > 0 && ' Data belum lengkap untuk ' + affected.map(c => c.name).join(', ') + '.'} {account.connection === 'reconnect' && 'Hubungkan kembali akun SIAKAD.'}</span></div>}
    <WeeklySchedule schedule={data.schedule} now={now} connected={connected} working={working}/>
    <div className="workspace"><section className="list-pane" aria-label="Tugas dan kuis"><div className="tabs">
      <button aria-pressed={!all} onClick={() => setAll(false)}>Perlu dicek</button><button aria-pressed={all} onClick={() => setAll(true)}>Semua aktivitas <span>{selected.length}</span></button></div>
      <div className="agenda-filters">
        <select aria-label="Filter mata kuliah" value={course} onChange={e => filterCourse(e.target.value)}><option value="">Semua mata kuliah</option>{courses.map(c => <option key={c.course_key} value={c.course_key}>{c.name}</option>)}</select>
        {all && <><label className="search"><Search size={17}/><input aria-label="Cari judul aktivitas" value={query} onChange={e => search(e.target.value)} placeholder="Cari judul aktivitas"/></label>
        <select aria-label="Filter status pengumpulan" value={status} onChange={e => filterStatus(e.target.value)}><option value="">Semua status</option>
          <option value="submitted">Sudah dikirim</option><option value="not_submitted">Belum dikirim</option><option value="draft">Draf</option>
          <option value="in_progress">Sedang dikerjakan</option><option value="unknown">Status belum diketahui</option>
          <option value="unverified_task">Tugas yang perlu diverifikasi</option></select></>}
      </div>
      {!all && unknown > 0 && <button className="verify-summary" onClick={() => { setAll(true); search(''); filterStatus('unverified_task'); }}>{unknown} tugas perlu dicek di Moodle</button>}
      {filtered.length ? all ? <ul className="rows">{filtered.map(row)}</ul> : groups.map((label, n) => {
        const items = filtered.filter(item => group(item, now) === n);
        if (!items.length) return null;
        const heading = <>{label}<span>{items.length}</span></>;
        return n === 0 ? <details key={label} className="overdue"><summary>{heading}<ChevronDown size={16}/></summary><ul className="rows">{items.map(row)}</ul></details> :
          <section key={label} className="day-group"><h2>{heading}</h2><ul className="rows">{items.map(row)}</ul></section>;
      }) : <div className="empty"><BookOpen/><h2>{all ? 'Tidak ada aktivitas yang cocok' : !started ? 'Menunggu data tugas' : 'Tidak ada aktivitas tertunda pada data yang terbaca'}</h2>
        <p>{all ? 'Coba ubah pencarian atau filter.' : !started ? connected ? 'Daftar muncul setelah kelas berhasil diperiksa.' : 'Aktifkan sinkronisasi untuk membaca tugas dan kuis dari Moodle.' : 'Lihat semua aktivitas untuk memeriksa riwayat tugas dan kuis.'}</p>
        {(all || started) && <button onClick={() => { reset(); setAll(true); }}>{all ? 'Reset filter' : 'Lihat semua aktivitas'}</button>}</div>}
    </section><aside className="agenda-reference" aria-label="Referensi akademik">
      <ScheduleDetails schedule={data.schedule}/><AcademicCalendar now={now}/>
      {!!courses.length && <details className="course-checks"><summary>Status mata kuliah</summary><ul className="courses">{courses.map(c => <li key={c.course_key}>
        <strong>{c.name}</strong><small>{states[c.state]}</small>{c.quiz_scan_complete === false && <small>Pemeriksaan kuis belum lengkap</small>}
        {c.state !== 'complete' && c.last_complete_at && <small>Terakhir lengkap {stamp(c.last_complete_at)}</small>}</li>)}</ul></details>}
    </aside></div></div>;
}
