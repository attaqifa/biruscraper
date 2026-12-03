'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, BookOpen, ChevronDown, CircleAlert, Clock3, RefreshCw, Search } from 'lucide-react';
import { countdown, courseTones, group, groups, stamp, statusLabels, todayMeetings, wibDate, type Snapshot } from './model';
import { MeetingRow, ScheduleDetails, ScheduleNote } from './weekly-schedule';
import { CourseDot } from './course-dot';
import { quizActivity, taskActivity, type Activity } from './quiz-agenda';
import { AcademicCalendar } from './academic-calendar';
import { TaskDetail } from './task-detail';

const states = { complete: 'Sudah diperiksa', partial: 'Terbaca sebagian', failed: 'Belum berhasil diperiksa', unlinked: 'LMS belum tertaut' };
const syncLabels = { idle: 'Menunggu pembaruan pertama', queued: 'Menunggu giliran', running: 'Sedang membaca kelas', complete: 'Pembaruan selesai', partial: 'Sebagian data tertunda', failed: 'Pembaruan terhenti' };
const hours = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const day = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'long', weekday: 'long' });
const when = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayMs = 86_400_000;
const moodleHref = (item: Activity) => 'https://lmsslc.polinema.ac.id/mod/' + (item.kind === 'task' ? 'assign' : 'quiz') + '/view.php?id=' + encodeURIComponent(item.source.id);

function timeLabel(iso: string, now: number) {
  const ms = Date.parse(iso);
  return wibDate(ms) === wibDate(now) ? hours.format(ms) + ' WIB' : stamp(iso);
}

// Chip colour follows risk, not activity: overdue and unsent > due within 24 hours > unsent > draft > sent.
function statusChip(item: Activity, now: number) {
  if (item.timing === 'Buka') return { className: 'status upcoming', label: 'Belum dibuka' };
  const left = item.due_at ? Date.parse(item.due_at) - now : NaN;
  const open = !item.archived && item.status !== 'submitted' && item.status !== 'unknown';
  return { className: 'status ' + item.status + (open && left <= 0 ? ' late' : open && left < dayMs ? ' soon' : ''), label: statusLabels[item.status] };
}

function ActivityRow({ item, course, tone, now, openSettings }: {
  item: Activity; course: string; tone?: number; now: number; openSettings?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const task = item.kind === 'task' ? item.source : null;
  const quiz = item.kind === 'quiz' ? item.source : null;
  const href = moodleHref(item);
  const left = item.due_at ? Date.parse(item.due_at) - now : 0;
  const soon = !item.archived && item.timing !== 'Buka' && left > 0 && left < dayMs;
  const chip = statusChip(item, now);
  const urgent = soon && chip.className.endsWith(' soon');
  const grade = task?.grading_text;
  const verify = task?.submission === 'unknown';
  // Keep the chevron glued to the last word so it never wraps onto a line of its own.
  const words = item.source.title.trim().split(/\s+/);
  const last = words.pop();
  return <li className={'task activity' + (item.status === 'submitted' ? ' done' : '')}>
    <div><button className="task-title activity-title" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {words.length ? words.join(' ') + ' ' : ''}<span className="nowrap">{last}<ChevronDown size={14} aria-hidden="true"/></span></button>
      <small><CourseDot tone={tone}/>{task ? 'Tugas' : 'Kuis'} · {course}</small></div>
    <div className={'deadline' + (urgent ? ' urgent' : '')}>{item.due_at ? <>
      <small>{item.timing}</small><time dateTime={item.due_at}>{timeLabel(item.due_at, now)}</time>
      {soon && <small>{countdown(left)}</small>}</> : item.due_text ? <>{item.due_text}<small>Waktu perlu diperiksa</small></> : 'Tanpa tenggat tercantum'}</div>
    <div><span className={chip.className}>{chip.label}</span>
      {item.kind === 'quiz' && item.timing !== 'Buka' && <small>{item.access}</small>}
      {grade && <small>{grade.toLowerCase() === 'not graded' ? 'Belum dinilai' : grade.toLowerCase() === 'graded' ? 'Sudah dinilai' : grade}</small>}
      {item.status === 'submitted' && <small>Diperiksa {timeLabel(item.source.checked_at, now)}</small>}
      <a className="row-moodle" href={href} target="_blank" rel="noreferrer" aria-label={(verify ? 'Cek ' : 'Buka ') + item.source.title + ' di Moodle'}>
        {verify ? 'Cek di Moodle' : 'Moodle'}<ArrowUpRight size={13} aria-hidden="true"/></a></div>
    {expanded && task && <TaskDetail task={task} href={href} openSettings={openSettings}/>}
    {expanded && quiz && <div className="task-detail">
      <div className="task-detail-source"><a href={href} target="_blank" rel="noreferrer">Buka di Moodle <ArrowUpRight size={14} aria-hidden="true"/></a>
        <small>Diperiksa {stamp(quiz.checked_at)}</small></div>
      <p>Buka · {quiz.opens_at ? stamp(quiz.opens_at) : quiz.opens_text ?? 'Waktu belum terbaca'}</p>
      <p>Tutup · {quiz.closes_at ? stamp(quiz.closes_at) : quiz.closes_text ?? 'Waktu belum terbaca'}</p></div>}
  </li>;
}

// The one deadline to act on first: the nearest open task or quiz that is still unsent.
function NextUp({ item, course, tone, now }: { item: Activity; course: string; tone?: number; now: number }) {
  const due = Date.parse(item.due_at!);
  const left = due - now;
  return <section className="next-up" aria-labelledby="next-heading"><h2 id="next-heading">Berikutnya</h2>
    <div className="next-item">
      <div className="next-what"><strong>{item.source.title}</strong><small><CourseDot tone={tone}/>{item.kind === 'task' ? 'Tugas' : 'Kuis'} · {course}</small></div>
      <p className="next-when"><time dateTime={item.due_at!}>{wibDate(due) === wibDate(now) ? 'Hari ini ' + hours.format(due) : when.format(due)} WIB</time>
        <span>{left < dayMs ? countdown(left) : Math.floor(left / dayMs) + ' hari lagi'}</span>
        <span className={statusChip(item, now).className}>{statusLabels[item.status]}</span></p>
      <a className="primary next-open" href={moodleHref(item)} target="_blank" rel="noreferrer">Buka {item.kind === 'task' ? 'tugas' : 'kuis'} di Moodle <ArrowUpRight size={16} aria-hidden="true"/></a>
    </div></section>;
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
  const tones = courseTones(courses);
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
  const row = (item: Activity) => <ActivityRow key={item.kind + '-' + item.source.id} item={item} now={now} tone={tones.key(item.source.course_key)}
    course={names.get(item.source.course_key) ?? 'Mata kuliah'} openSettings={connected ? undefined : openSettings}/>;
  const reset = () => { filterCourse(''); filterStatus(''); search(''); };

  // Today's timeline: classes and today's deadlines in time order, split by a "now" marker.
  const meetings = !all && !course && data.schedule?.week ? todayMeetings(data.schedule.week.meetings, now) : [];
  const todayItems = all ? [] : filtered.filter(item => group(item, now) === 1);
  const entries = [
    ...meetings.map(({ meeting, start, end }, n) => ({ at: start, node: <MeetingRow key={'meeting-' + n + '-' + meeting.code}
      meeting={meeting} start={start} end={end} now={now} tone={tones.title(meeting.title)}/> })),
    ...todayItems.map(item => ({ at: Date.parse(item.due_at!), node: row(item) })),
  ].sort((a, b) => a.at - b.at);
  const past = entries.filter(entry => entry.at <= now).length;
  const summary = [meetings.length && meetings.length + ' kuliah', todayItems.length && todayItems.length + ' aktivitas'].filter(Boolean).join(' · ');
  const today = !all && (todayItems.length > 0 || (!course && (started || !!data.schedule))) &&
    <section key="today" className="day-group today" aria-labelledby="today-heading">
      <div className="today-head"><h2 id="today-heading">Hari ini</h2>{summary && <p>{summary}</p>}</div>
      {entries.length ? <ol className="rows timeline">{entries.slice(0, past).map(entry => entry.node)}
        <li className="now-line">Sekarang {hours.format(now)} WIB</li>{entries.slice(past).map(entry => entry.node)}</ol>
        : <p className="today-empty">{course ? 'Tidak ada tenggat hari ini untuk mata kuliah ini.' : 'Tidak ada kuliah atau tenggat hari ini.'}</p>}
      {!course && <ScheduleNote schedule={data.schedule} now={now} connected={connected} working={working} tones={tones}/>}
    </section>;

  const empty = <div className="empty"><BookOpen/><h2>{all ? 'Tidak ada aktivitas yang cocok' : !started ? connected ? 'Menunggu data tugas' : 'Agenda masih kosong' : 'Tidak ada aktivitas tertunda pada data yang terbaca'}</h2>
    <p>{all ? 'Coba ubah pencarian atau filter.' : !started ? connected ? 'Daftar muncul setelah kelas berhasil diperiksa.' : 'Aktifkan sinkronisasi agar tugas dan kuis dari Moodle muncul di sini, diurutkan dari tenggat terdekat.' : 'Lihat semua aktivitas untuk memeriksa riwayat tugas dan kuis.'}</p>
    {(all || started) && <button onClick={() => { reset(); setAll(true); }}>{all ? 'Reset filter' : 'Lihat semua aktivitas'}</button>}</div>;
  const warn = account.sync === 'failed' || account.sync === 'partial' || account.connection === 'reconnect' || affected.length > 0;
  const syncNote = [
    working ? syncLabels[account.sync] + '.' + (completed > 0 ? ' ' + completed + ' kelas selesai diperiksa.' : '')
      : (account.sync === 'failed' || account.sync === 'partial') && syncLabels[account.sync] + '.',
    affected.length > 0 && 'Data belum lengkap untuk ' + affected.map(c => c.name).join(', ') + '.',
    account.connection === 'reconnect' && 'Hubungkan kembali akun SIAKAD.',
  ].filter(Boolean).join(' ');
  // Recent submissions stay in view as a positive confirmation instead of silently dropping off the list.
  const sent = all ? [] : selected.filter(item => item.status === 'submitted' && item.due_at
    && Date.parse(item.due_at) > now - dayMs && Date.parse(item.due_at) - now < 7 * dayMs)
    .sort((a, b) => Date.parse(a.due_at!) - Date.parse(b.due_at!));
  const next = activities.filter(item => !item.archived && item.timing !== 'Buka' && item.status !== 'submitted'
    && item.due_at && Date.parse(item.due_at) > now).sort((a, b) => Date.parse(a.due_at!) - Date.parse(b.due_at!))[0];

  return <div className="agenda">
    <div className="page-heading agenda-heading"><h1>Agenda saya</h1>
      <button className={connected ? 'agenda-refresh' : 'primary'} disabled={disabled && connected} onClick={connected ? refresh : openSettings}>{connected ? <RefreshCw size={16}/> : <BookOpen size={16}/>}
        <span>{connected ? retry ? 'Coba perbarui lagi' : working ? 'Memperbarui…' : 'Perbarui sekarang' : account.connection === 'reconnect' ? 'Hubungkan kembali' : 'Aktifkan sinkronisasi'}</span></button>
      <p>{day.format(now)} · {account.last_complete_at ? 'Terakhir diperbarui lengkap ' + timeLabel(account.last_complete_at, now) : 'Belum ada pembaruan tugas lengkap.'}
        {syncNote && ' · '}<span role="status" className={'agenda-sync' + (warn && !working ? ' warn' : '')}>{syncNote && <>{warn && !working
          ? <CircleAlert size={15} aria-hidden="true"/> : <Clock3 size={15} aria-hidden="true"/>}{syncNote}</>}</span></p>
    </div>
    <div className="workspace">{next && <NextUp item={next} now={now} tone={tones.key(next.source.course_key)} course={names.get(next.source.course_key) ?? 'Mata kuliah'}/>}
      <section className="list-pane" aria-label="Tugas dan kuis"><div className="tabs">
      <button aria-pressed={!all} onClick={() => setAll(false)}>Perlu dicek</button><button aria-pressed={all} onClick={() => setAll(true)}>Semua aktivitas <span>{selected.length}</span></button></div>
      <div className="agenda-filters">
        <select aria-label="Filter mata kuliah" value={course} onChange={e => filterCourse(e.target.value)}><option value="">Semua mata kuliah</option>{courses.map(c => <option key={c.course_key} value={c.course_key}>{c.name}</option>)}</select>
        {all && <><label className="search"><Search size={17}/><input aria-label="Cari judul aktivitas" value={query} onChange={e => search(e.target.value)} placeholder="Cari judul aktivitas"/></label>
        <select aria-label="Filter status pengumpulan" value={status} onChange={e => filterStatus(e.target.value)}><option value="">Semua status</option>
          {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          <option value="unverified_task">Tugas yang perlu diverifikasi</option></select></>}
        {!all && unknown > 0 && <button className="verify-summary" onClick={() => { setAll(true); search(''); filterStatus('unverified_task'); }}>Status {unknown} tugas belum diketahui</button>}
      </div>
      {all ? filtered.length ? <ul className="rows">{filtered.map(row)}</ul> : empty : <>{groups.map((label, n) => {
        if (n === 1) return today || null;
        const items = filtered.filter(item => group(item, now) === n);
        if (!items.length) return null;
        const heading = <>{label}<span>{items.length}</span></>;
        const unsent = items.filter(item => item.status === 'not_submitted').length;
        return n === 0 ? <details key={label} className="overdue" open={unsent > 0}><summary>{heading}{unsent > 0 && <small>{unsent} belum dikirim</small>}<ChevronDown size={16} aria-hidden="true"/></summary><ul className="rows">{items.map(row)}</ul></details> :
          <section key={label} className="day-group"><h2>{heading}</h2><ul className="rows">{items.map(row)}</ul></section>;
      })}{!filtered.length && empty}
      {!!sent.length && <section className="day-group sent-group"><h2>Sudah dikirim<span>{sent.length}</span></h2>
        <p>Tenggat dalam 24 jam terakhir atau 7 hari ke depan, menurut pemeriksaan terakhir Moodle.</p><ul className="rows">{sent.map(row)}</ul></section>}</>}
    </section><aside className="agenda-reference" aria-label="Referensi akademik">
      <ScheduleDetails schedule={data.schedule} tones={tones}/><AcademicCalendar now={now}/>
      {!!courses.length && <section className="course-checks" aria-labelledby="course-checks-heading"><h2 id="course-checks-heading">Pemeriksaan Moodle</h2><ul className="courses">{courses.map(c => <li key={c.course_key}>
        <strong><CourseDot tone={tones.key(c.course_key)}/>{c.name}</strong><small>{states[c.state]} · {timeLabel(c.checked_at, now)}</small>{c.quiz_scan_complete === false && <small>Pemeriksaan kuis belum lengkap</small>}
        {c.state !== 'complete' && c.last_complete_at && <small>Terakhir lengkap {stamp(c.last_complete_at)}</small>}</li>)}</ul></section>}
    </aside></div></div>;
}
