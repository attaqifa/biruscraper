'use client';

import { useState, type AnchorHTMLAttributes, type ReactNode } from 'react';
import { ArrowUpRight, BookOpen, ChevronDown, CircleAlert, Clock3, RefreshCw, Search } from 'lucide-react';
import { countdown, courseTones, group, groups, isDone, stamp, statusLabels, todayMeetings, wibDate, type Snapshot } from './model';
import { MeetingRow, ScheduleNote } from './weekly-schedule';
import { CourseDot } from './course-dot';
import { quizActivity, taskActivity, type Activity } from './quiz-agenda';
import { calendarNote } from './academic-calendar';
import type { MarkTask } from './mark-done';
import { gradeLabel, TaskDetail } from './task-detail';
import { useNow } from './use-now';

const states = { complete: 'Sudah diperiksa', partial: 'Terbaca sebagian', failed: 'Belum berhasil diperiksa', unlinked: 'LMS belum tertaut' };
const syncLabels = { idle: 'Menunggu pembaruan pertama', queued: 'Menunggu giliran', running: 'Sedang membaca kelas', complete: 'Pembaruan selesai', partial: 'Sebagian data tertunda', failed: 'Pembaruan terhenti' };
const hours = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const day = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'long', weekday: 'long' });
const shortDay = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'short', day: 'numeric', month: 'short' });
const longDay = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric' });
const dayMs = 86_400_000;
const moodleHref = (item: Activity) => 'https://lmsslc.polinema.ac.id/mod/' + (item.kind === 'task' ? 'assign' : 'quiz') + '/view.php?id=' + encodeURIComponent(item.source.id);

function timeLabel(iso: string, now: number) {
  const ms = Date.parse(iso);
  return wibDate(ms) === wibDate(now) ? hours.format(ms) + ' WIB' : stamp(iso);
}

// Near dates read as people say them; the full date with WIB is in the details.
function dueLabel(iso: string, now: number) {
  const ms = Date.parse(iso);
  const date = wibDate(ms);
  const name = date === wibDate(now) ? 'Hari ini' : date === wibDate(now + dayMs) ? 'Besok' : date === wibDate(now - dayMs) ? 'Kemarin'
    : (date.slice(0, 4) === wibDate(now).slice(0, 4) ? shortDay : longDay).format(ms) + ',';
  return name + ' ' + hours.format(ms);
}

// Chip colour follows risk, not activity: overdue and unsent > due within 24 hours > unsent > draft > sent.
function statusChip(item: Activity, now: number) {
  if (item.timing === 'Buka') return { className: 'status upcoming', label: 'Belum dibuka' };
  const left = item.due_at ? Date.parse(item.due_at) - now : NaN;
  const open = !item.archived && !isDone(item.status) && item.status !== 'unknown';
  return { className: 'status ' + item.status + (open && left <= 0 ? ' late' : open && left < dayMs ? ' soon' : ''), label: statusLabels[item.status] };
}

// The title doubles as the toggle for details; the chevron stays glued to the last word so it never wraps alone.
function TitleToggle({ title, expanded, toggle }: { title: string; expanded: boolean; toggle: () => void }) {
  const words = title.trim().split(/\s+/);
  const last = words.pop();
  return <button className="task-title activity-title" type="button" aria-expanded={expanded} onClick={toggle}>
    {words.length ? words.join(' ') + ' ' : ''}<span className="nowrap">{last}<ChevronDown size={14} aria-hidden="true"/></span></button>;
}

function ActivityDetail({ item, mark, openSettings }: { item: Activity; mark: MarkTask; openSettings?: () => void }) {
  const href = moodleHref(item);
  if (item.kind === 'task') return <TaskDetail task={item.source} href={href} mark={mark} openSettings={openSettings}/>;
  const quiz = item.source;
  return <div className="task-detail">
    <div className="task-detail-source"><a href={href} target="_blank" rel="noreferrer">Buka di Moodle <ArrowUpRight size={14} aria-hidden="true"/></a>
      <small>Diperiksa {stamp(quiz.checked_at)}</small></div>
    <p>{item.access}</p>
    <p>Buka · {quiz.opens_at ? stamp(quiz.opens_at) : quiz.opens_text ?? 'Waktu belum terbaca'}</p>
    <p>Tutup · {quiz.closes_at ? stamp(quiz.closes_at) : quiz.closes_text ?? 'Waktu belum terbaca'}</p></div>;
}

type ItemProps = { item: Activity; course: string; tone?: number; now: number; mark: MarkTask; openSettings?: () => void };

// A row answers four questions only: what, which course, when, and is it sent. The rest waits in the details.
function ActivityRow({ item, course, tone, now, mark, openSettings }: ItemProps) {
  const [expanded, setExpanded] = useState(false);
  const left = item.due_at ? Date.parse(item.due_at) - now : 0;
  const soon = !item.archived && item.timing !== 'Buka' && left > 0 && left < dayMs;
  const chip = statusChip(item, now);
  const urgent = soon && chip.className.endsWith(' soon');
  const grade = item.kind === 'task' ? item.source.grading_text : null;
  return <li className={'task activity' + (isDone(item.status) ? ' done' : '')}>
    <div><TitleToggle title={item.source.title} expanded={expanded} toggle={() => setExpanded(!expanded)}/>
      <small><CourseDot tone={tone}/>{item.kind === 'quiz' && 'Kuis · '}{course}</small></div>
    <div className={'deadline' + (urgent ? ' urgent' : '')}>{item.due_at ? <>
      {item.kind === 'quiz' && <span>{item.timing} </span>}<time dateTime={item.due_at}>{dueLabel(item.due_at, now)}</time>
      {soon && <small>{countdown(left)}</small>}</> : item.due_text ? <>{item.due_text}<small>Waktu perlu diperiksa</small></> : 'Tanpa tenggat tercantum'}</div>
    <div><span className={chip.className}>{chip.label}</span>
      {item.kind === 'quiz' && item.timing !== 'Buka' && !item.archived && item.access !== 'Sedang dibuka' && <small>{item.access}</small>}
      {grade && grade.toLowerCase() !== 'not graded' && <small>{gradeLabel(grade)}</small>}
      {item.kind === 'task' && item.status === 'unknown' && <a className="row-moodle" href={moodleHref(item)} target="_blank" rel="noreferrer"
        aria-label={'Cek ' + item.source.title + ' di Moodle'}>Cek di Moodle<ArrowUpRight size={13} aria-hidden="true"/></a>}</div>
    {expanded && <ActivityDetail item={item} mark={mark} openSettings={openSettings}/>}
  </li>;
}

// The one deadline to act on first. It is shown here only, not repeated in the groups below.
function NextUp({ item, course, tone, now, mark, openSettings }: ItemProps) {
  const [expanded, setExpanded] = useState(false);
  const left = Date.parse(item.due_at!) - now;
  return <section className="next-up" aria-labelledby="next-heading"><h2 id="next-heading">Tenggat terdekat</h2>
    <div className="next-item">
      <div className="next-what"><TitleToggle title={item.source.title} expanded={expanded} toggle={() => setExpanded(!expanded)}/>
        <small><CourseDot tone={tone}/>{item.kind === 'quiz' && 'Kuis · '}{course}</small></div>
      <p className="next-when"><time dateTime={item.due_at!}>{dueLabel(item.due_at!, now)}</time>
        <span>{left < dayMs ? countdown(left) : Math.floor(left / dayMs) + ' hari lagi'}</span>
        <span className={statusChip(item, now).className}>{statusLabels[item.status]}</span></p>
      <a className="primary next-open" href={moodleHref(item)} target="_blank" rel="noreferrer">Buka {item.kind === 'task' ? 'tugas' : 'kuis'} di Moodle <ArrowUpRight size={16} aria-hidden="true"/></a>
      {expanded && <ActivityDetail item={item} mark={mark} openSettings={openSettings}/>}
    </div></section>;
}

// Work that slipped this week opens by itself; older leftovers stay folded so they never push today off the screen.
// The choice is made once: marking a task done must not fold the list under the student's finger.
function Overdue({ items, now, children }: { items: Activity[]; now: number; children: ReactNode }) {
  const [recent] = useState(() => items.some(item => item.status !== 'unknown' && now - Date.parse(item.due_at!) < 7 * dayMs));
  const unsent = items.filter(item => item.status === 'not_submitted').length;
  return <details id="lewat-tenggat" className="overdue" open={recent}><summary>{groups[0]}<span>{items.length}</span>
    {unsent > 0 && unsent < items.length && <small>{unsent} belum dikirim</small>}<ChevronDown size={16} aria-hidden="true"/></summary>
    <div className="overdue-body">{items.some(item => item.kind === 'task') && <p>Sudah dikumpulkan di luar Moodle? Buka tugasnya, lalu tahan tombol Tandai selesai.</p>}
      <ul className="rows">{children}</ul></div></details>;
}

// Counts double as shortcuts: each one jumps to its part of the list.
function jump(id: string) {
  requestAnimationFrame(() => {
    const target = document.getElementById(id) ?? document.getElementById('next-heading');
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  });
}

export function Agenda({ data, mark, openSettings, refresh, disabled, retry, scheduleLink }: { data: Snapshot; mark: MarkTask; openSettings: () => void;
  refresh: () => void; disabled: boolean; retry: boolean; scheduleLink: AnchorHTMLAttributes<HTMLAnchorElement> }) {
  const [all, setAll] = useState(false);
  const [query, search] = useState('');
  const [course, filterCourse] = useState('');
  const [status, filterStatus] = useState('');
  const now = useNow();
  const { account, courses } = data;
  const names = new Map(courses.map(c => [c.course_key, c.name]));
  const tones = courseTones(courses);
  const connected = account.connection === 'connected';
  const working = account.sync === 'running' || account.sync === 'queued';
  const started = !!account.last_complete_at || courses.some(c => c.state === 'complete');
  const affected = courses.filter(c => c.state !== 'complete' || c.quiz_scan_complete === false);
  const activities: Activity[] = [...data.assignments.map(taskActivity), ...(data.quizzes ?? []).map(q => quizActivity(q, now))];
  const unknown = activities.filter(item => item.kind === 'task' && item.status === 'unknown').length;
  // The filters belong to "Semua aktivitas"; the daily list always shows everything that still needs a look.
  // That daily list starts at the nearest deadline; the full history starts at the newest, so September is not on top in December.
  const dueAt = (item: Activity) => item.due_at ? Date.parse(item.due_at) : all ? -Infinity : Infinity;
  const filtered = activities.filter(item => all
    ? (!course || item.source.course_key === course) && (!status || item.status === status || (status === 'unverified_task' && item.kind === 'task' && item.status === 'unknown'))
      && item.source.title.toLocaleLowerCase('id').includes(query.trim().toLocaleLowerCase('id'))
    : !item.archived).sort((a, b) => (all ? dueAt(b) - dueAt(a) : dueAt(a) - dueAt(b)) || a.source.title.localeCompare(b.source.title, 'id'));
  const attemptStart = account.last_attempt_at ? Date.parse(account.last_attempt_at) : null;
  const completed = account.sync === 'running' && attemptStart !== null
    ? courses.filter(c => c.state === 'complete' && Date.parse(c.checked_at) >= attemptStart).length : 0;
  const itemProps = (item: Activity) => ({ item, now, mark, tone: tones.key(item.source.course_key),
    course: names.get(item.source.course_key) ?? 'Mata kuliah', openSettings: connected ? undefined : openSettings });
  const row = (item: Activity) => <ActivityRow key={item.kind + '-' + item.source.id} {...itemProps(item)}/>;
  // `filtered` is already sorted by deadline, so the first open one is the nearest.
  const next = all ? undefined : filtered.find(item => item.timing !== 'Buka' && item.due_at && Date.parse(item.due_at) > now);
  const listed = filtered.filter(item => item !== next);
  const reset = () => { filterCourse(''); filterStatus(''); search(''); };

  // Today's timeline: classes and today's deadlines in time order, split by a "now" marker.
  const meetings = !all && data.schedule?.week ? todayMeetings(data.schedule.week.meetings, now) : [];
  const todayItems = all ? [] : listed.filter(item => group(item, now) === 1);
  const entries = [
    ...meetings.map(({ meeting, start, end }, n) => ({ at: start, node: <MeetingRow key={'meeting-' + n + '-' + meeting.code}
      meeting={meeting} start={start} end={end} now={now} tone={tones.title(meeting.title)}/> })),
    ...todayItems.map(item => ({ at: Date.parse(item.due_at!), node: row(item) })),
  ].sort((a, b) => a.at - b.at);
  const past = entries.filter(entry => entry.at <= now).length;
  const nextIsToday = !!next && group(next, now) === 1;
  const other = nextIsToday ? 'tenggat lain' : 'tenggat';
  const summary = [meetings.length && meetings.length + ' kuliah', todayItems.length && todayItems.length + ' ' + other].filter(Boolean).join(' · ');
  const occasion = calendarNote(wibDate(now));
  const today = !all && (todayItems.length > 0 || started || !!data.schedule) &&
    <section id="hari-ini" className="day-group today" aria-labelledby="today-heading">
      <div className="today-head"><h2 id="today-heading">Hari ini</h2>{summary && <p>{summary}</p>}</div>
      {occasion && <p className="occasion">{occasion}</p>}
      {entries.length ? <ol className="rows timeline">{entries.slice(0, past).map(entry => entry.node)}
        <li className="now-line">Sekarang {hours.format(now)} WIB</li>{entries.slice(past).map(entry => entry.node)}</ol>
        : <p className="today-empty">Tidak ada kuliah atau {other} hari ini.</p>}
      <ScheduleNote schedule={data.schedule} now={now} connected={connected} working={working} tones={tones}/>
      <a className="schedule-link" {...scheduleLink}>Lihat jadwal kuliah</a>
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
  // A task the member just marked stays too, whatever its deadline, so the mark is easy to undo.
  const markedAt = (item: Activity) => item.status === 'marked' && item.kind === 'task' && item.source.marked_at ? Date.parse(item.source.marked_at) : -Infinity;
  const dueTime = (item: Activity) => item.due_at ? Date.parse(item.due_at) : Number.MAX_SAFE_INTEGER;
  const sent = all ? [] : activities.filter(item => isDone(item.status) && (markedAt(item) > now - 7 * dayMs
    || (dueTime(item) > now - dayMs && dueTime(item) - now < 7 * dayMs))).sort((a, b) => dueTime(a) - dueTime(b));
  // The whole agenda at a glance. A quiz that has yet to open counts too, so each number matches its list below.
  const open = activities.filter(item => !item.archived);
  const due = (n: number) => open.filter(item => group(item, now) === n).length;
  const late = open.filter(item => item.status !== 'unknown' && group(item, now) === 0).length;
  const counts = [
    { count: late, label: groups[0], target: 'lewat-tenggat' },
    { count: due(1), label: groups[1], target: nextIsToday && !todayItems.length ? 'next-heading' : 'hari-ini' },
    { count: due(2), label: groups[2], target: 'tujuh-hari' },
  ];
  const section = (n: number) => {
    const items = listed.filter(item => group(item, now) === n);
    if (!items.length) return null;
    return n === 0 ? <Overdue items={items} now={now}>{items.map(row)}</Overdue>
      : <section key={n} id={n === 2 ? 'tujuh-hari' : undefined} className="day-group"><h2>{groups[n]}<span>{items.length}</span></h2><ul className="rows">{items.map(row)}</ul></section>;
  };

  return <div className="agenda">
    <div className="page-heading agenda-heading"><h1>Agenda saya</h1>
      <button className={connected ? 'agenda-refresh' + (retry ? ' retry' : working ? ' busy' : '') : 'primary'} disabled={disabled && connected} onClick={connected ? refresh : openSettings}>{connected ? <RefreshCw size={16}/> : <BookOpen size={16}/>}
        <span>{connected ? retry ? 'Coba perbarui lagi' : working ? 'Memperbarui…' : 'Perbarui sekarang' : account.connection === 'reconnect' ? 'Hubungkan kembali' : 'Aktifkan sinkronisasi'}</span></button>
      <p>{day.format(now)} · {account.last_complete_at ? 'Diperbarui ' + timeLabel(account.last_complete_at, now) : 'Belum ada pembaruan tugas lengkap.'}
        {syncNote && ' · '}<span role="status" className={'agenda-sync' + (warn && !working ? ' warn' : '')}>{syncNote && <>{warn && !working
          ? <CircleAlert size={15} aria-hidden="true"/> : <Clock3 size={15} aria-hidden="true"/>}{syncNote}</>}</span></p>
      {started && (counts.some(({ count }) => count > 0) ? <div className="agenda-counts" role="group" aria-label="Ringkasan tenggat">
        {counts.map(({ count, label, target }) => <button key={target} type="button" disabled={!count} className={target === 'lewat-tenggat' ? 'late' : undefined}
          onClick={() => { setAll(false); jump(target); }}><strong>{count}</strong> <span>{label}</span></button>)}</div>
        : <p className="agenda-brief">Tidak ada tenggat sampai 7 hari ke depan{warn || unknown > 0 ? ' pada data yang terbaca' : ''}.</p>)}
    </div>
    <section className="list-pane" aria-label="Tugas dan kuis"><div className="tabs">
      <button aria-pressed={!all} onClick={() => setAll(false)}>Perlu dicek</button><button aria-pressed={all} onClick={() => setAll(true)}>Semua aktivitas <span>{activities.length}</span></button></div>
      {all ? <><div className="agenda-filters">
        <label className="search"><Search size={17}/><input aria-label="Cari judul aktivitas" value={query} onChange={e => search(e.target.value)} placeholder="Cari judul aktivitas"/></label>
        <select aria-label="Filter mata kuliah" value={course} onChange={e => filterCourse(e.target.value)}><option value="">Semua mata kuliah</option>{courses.map(c => <option key={c.course_key} value={c.course_key}>{c.name}</option>)}</select>
        <select aria-label="Filter status pengumpulan" value={status} onChange={e => filterStatus(e.target.value)}><option value="">Semua status</option>
          {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          <option value="unverified_task">Tugas yang perlu diverifikasi</option></select>
      </div>{filtered.length ? <ul className="rows">{filtered.map(row)}</ul> : empty}</> : <div className={'agenda-columns' + (today ? ' with-today' : '')}>
      <div className="agenda-first">{next && <NextUp key={next.kind + '-' + next.source.id} {...itemProps(next)}/>}{section(0)}</div>
      {today}
      <div className="agenda-later">{[2, 3, 4, 5].map(section)}{!filtered.length && empty}
      {unknown > 0 && <button className="verify-summary" onClick={() => { setAll(true); reset(); filterStatus('unverified_task'); }}>Status {unknown} tugas belum diketahui</button>}
      {!!sent.length && <details className="fold sent-group"><summary><h2>Selesai</h2><span>{sent.length}</span><ChevronDown size={16} aria-hidden="true"/></summary>
        <p>Dikirim di Moodle atau kamu tandai sendiri. Yang lebih lama ada di Semua aktivitas.</p><ul className="rows">{sent.map(row)}</ul></details>}
      {!!courses.length && <details className="fold course-checks" open={affected.length > 0}><summary><h2>Pemeriksaan Moodle</h2>
        <small>{affected.length ? affected.length + ' kelas belum lengkap' : courses.length + ' kelas lengkap'}</small><ChevronDown size={16} aria-hidden="true"/></summary><ul className="courses">{courses.map(c => <li key={c.course_key}>
        <strong><CourseDot tone={tones.key(c.course_key)}/>{c.name}</strong><small>{states[c.state]} · {timeLabel(c.checked_at, now)}</small>{c.quiz_scan_complete === false && <small>Pemeriksaan kuis belum lengkap</small>}
        {c.state !== 'complete' && c.last_complete_at && <small>Terakhir lengkap {stamp(c.last_complete_at)}</small>}</li>)}</ul></details>}
      </div></div>}
    </section></div>;
}
