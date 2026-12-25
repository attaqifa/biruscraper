'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, ChevronDown, ClipboardList, Download, FileText, Folder, Link2, Search } from 'lucide-react';
import type { CourseSection, Material, MaterialDetail, TaskHint } from '../../src/course-content.ts';
import type { MaterialScan } from '../../src/material-tasks.ts';
import { type Snapshot, type Task, countdown, courseTones, isDone, stamp, statusLabels, taskStatus } from './model';
import { CourseDot } from './course-dot';
import type { MarkTask } from './mark-done';
import { TaskDetail } from './task-detail';
import { saveDownload } from './download';

const labels = { assign: 'Tugas Moodle', resource: 'File', folder: 'Folder', url: 'Tautan', page: 'Halaman Moodle',
  book: 'Buku Moodle', label: 'Catatan dosen', quiz: 'Kuis', other: 'Aktivitas Moodle' };
const icons = { assign: ClipboardList, resource: FileText, folder: Folder, url: Link2, page: BookOpen, book: BookOpen,
  label: FileText, quiz: ClipboardList, other: BookOpen };

async function libraryRequest(params: Record<string, string>, signal: AbortSignal) {
  const response = await fetch('/api/course-content?' + new URLSearchParams(params), { signal, cache: 'no-store' });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error ?? 'Materi belum dapat diambil. Coba lagi.');
  }
  return response;
}

function useLibraryData<T>(course: string, item?: string) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    libraryRequest(item ? { course, item } : { course }, request.signal).then(result => result.json()).then(data => {
      if (!request.signal.aborted) setState({ data });
    }, error => {
      if (!request.signal.aborted) setState({ error: error instanceof Error && !(error instanceof TypeError) ? error.message : 'Koneksi terputus. Coba lagi.' });
    });
    return () => request.abort();
  }, [course, item, attempt]);
  return { ...state, retry: () => { setState({}); setAttempt(attempt + 1); } };
}

function Evidence({ hints, embedded = [] }: { hints: TaskHint[]; embedded?: Material['embedded'] }) {
  if (!hints.length && !embedded.length) return null;
  return <div className="material-evidence">
    {!!hints.length && <><strong>Kemungkinan instruksi tugas</strong>
      {hints.map(({ text, location }, index) => <blockquote key={index}>
        {location && <small>{location}</small>}<p>{text}</p>
      </blockquote>)}</>}
    {!!embedded.length && <ul>{embedded.map(link => <li key={link.href}>
      <a href={link.href} target="_blank" rel="noreferrer">{link.title} <ArrowUpRight size={14} aria-hidden="true"/></a>
    </li>)}</ul>}
  </div>;
}

function LoadProblem({ message, retry }: { message: string; retry: () => void }) {
  return <div className="library-feedback"><p role="alert">{message}</p><button type="button" onClick={retry}>Coba lagi</button></div>;
}

function CourseFile({ course, item, file, name }: { course: string; item: string; file: string; name?: string }) {
  const [busy, setBusy] = useState<'download' | 'scan'>();
  const [error, setError] = useState('');
  const [scan, setScan] = useState<MaterialScan>();
  const active = useRef<AbortController>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function run(mode: 'download' | 'scan') {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setBusy(mode);
    setError('');
    try {
      const result = await libraryRequest({ course, item, file, ...(mode === 'scan' ? { mode } : {}) }, request.signal);
      if (mode === 'scan') setScan(await result.json());
      else await saveDownload(result, name ?? 'materi');
    } catch (problem) {
      if (!request.signal.aborted) setError(problem instanceof Error && !(problem instanceof TypeError) ? problem.message : 'Koneksi terputus. Coba lagi.');
    } finally {
      active.current = null;
      if (!request.signal.aborted) setBusy(undefined);
    }
  }

  return <div className="course-file">
    {name && <strong className="course-file-name">{name}</strong>}
    <div className="material-actions">
      <button type="button" disabled={!!busy} onClick={() => void run('download')}>
        <Download size={16} aria-hidden="true"/>{busy === 'download' ? 'Mengunduh…' : 'Unduh file'}</button>
      {(!name || /\.(?:pdf|docx|pptx)$/i.test(name)) && <button type="button" disabled={!!busy}
        onClick={() => scan ? setScan(undefined) : void run('scan')} aria-expanded={!!scan}>
        <Search size={16} aria-hidden="true"/>{busy === 'scan' ? 'Memeriksa…' : scan ? 'Tutup hasil' : 'Cek tugas dalam file'}</button>}
    </div>
    {busy === 'scan' && <p role="status" className="material-coverage">Membaca teks materi…</p>}
    {error && <p role="alert" className="material-coverage">{error}</p>}
    {scan && <div className="material-result" role="status"><p className="material-coverage">{scan.coverage}</p>
      <Evidence hints={scan.hints}/>
      {!!scan.hints.length || <p className="material-coverage">Belum ada instruksi tugas yang terdeteksi.</p>}
    </div>}
  </div>;
}

function OpenMaterial({ course, entry }: { course: string; entry: Material }) {
  const { data, error, retry } = useLibraryData<MaterialDetail>(course, entry.id);
  if (error) return <LoadProblem message={error} retry={retry}/>;
  if (!data) return <p role="status" className="library-feedback">Memuat isi dari Moodle…</p>;
  return <div className="material-open">
    <Evidence hints={data.hints} embedded={data.embedded}/>
    {data.files.length ? <ul className="material-files">{data.files.map(file => <li key={file.id}>
      <CourseFile course={course} item={entry.id} file={file.id} name={file.name}/>
    </li>)}</ul> : <p className="material-coverage">Tidak ada file terlampir. Buka di Moodle untuk membaca isi lengkap.</p>}
  </div>;
}

// Same status chip and under-24h countdown as the agenda, so a task reads alike in both places.
function TaskState({ task }: { task: Task }) {
  const left = task.due_at ? Date.parse(task.due_at) - Date.now() : NaN;
  const status = taskStatus(task);
  const soon = !isDone(status) && left > 0 && left < 86_400_000;
  const open = status === 'not_submitted' || status === 'draft';
  const urgent = soon && open;
  return <div className="material-task">
    {(task.due_at || task.due_text) && <small className={urgent ? 'urgent' : undefined}>
      Tenggat {task.due_at ? stamp(task.due_at) : task.due_text}{soon && ' · ' + countdown(left)}</small>}
    <span className={'status ' + status + (open && left <= 0 ? ' late' : urgent ? ' soon' : '')}>{statusLabels[status]}</span>
  </div>;
}

function MaterialRow({ entry, course, task, mark }: { entry: Material; course: string; task?: Task; mark: MarkTask }) {
  const [open, setOpen] = useState(false);
  const Icon = icons[entry.kind];
  const expandable = !!entry.href && (entry.kind === 'folder' || entry.kind === 'page' || !!task);
  return <li className="material-row">
    <div className="material-heading">
      <span className={`material-icon ${entry.kind === 'assign' ? 'material-icon-task' : ''}`}><Icon size={18} aria-hidden="true"/></span>
      <div className="material-heading-text">
        <h4>{entry.href ? <a href={entry.href} target="_blank" rel="noreferrer" aria-label={entry.title + ', buka di Moodle'}>
          {entry.title}<ArrowUpRight size={14} aria-hidden="true"/></a> : entry.title}</h4>
        <small>{labels[entry.kind]}</small>
        {task && <TaskState task={task}/>}
      </div>
    </div>
    <div className="material-body">
      <Evidence hints={entry.hints} embedded={entry.embedded}/>
      {entry.kind === 'resource' && entry.href && <CourseFile course={course} item={entry.id} file="main"/>}
      {expandable && <button type="button" className="task-more" aria-expanded={open} onClick={() => setOpen(!open)}>
        {task ? 'Detail tugas' : entry.kind === 'folder' ? 'Lihat file folder' : 'Cek tugas dan lampiran'} <ChevronDown size={14} aria-hidden="true"/>
      </button>}
      {open && entry.href && (task ? <TaskDetail task={task} href={entry.href} mark={mark}/> : <OpenMaterial course={course} entry={entry}/>)}
    </div>
  </li>;
}

// One topic, folded to its title. Topics with something to do open by themselves, so the page starts short but nothing due is hidden.
function Topic({ section, course, tasks, alone, mark }: { section: CourseSection; course: string; tasks: Map<string, Task>; alone: boolean; mark: MarkTask }) {
  const taskOf = (entry: Material) => entry.kind === 'assign' ? tasks.get(entry.id) : undefined;
  const unsent = section.items.filter(entry => { const task = taskOf(entry); return task && taskStatus(task) === 'not_submitted'; }).length;
  const hinted = [section, ...section.items].some(({ hints, embedded }) => hints.length > 0 || embedded.length > 0);
  const [open] = useState(alone || unsent > 0); // Decided once: marking the last task done must not fold the topic mid-tap.
  return <details className="material-section" open={open}>
    <summary><h3>{section.title}</h3>{unsent > 0 ? <span className="status not_submitted">{unsent} belum dikirim</span>
      : hinted ? <small>Ada instruksi tugas</small> : <small>{section.items.length ? section.items.length + ' isi' : 'Kosong'}</small>}
      <ChevronDown size={16} aria-hidden="true"/></summary>
    <Evidence hints={section.hints} embedded={section.embedded}/>
    {!!section.items.length && <ol className="material-list">{section.items.map(entry => <MaterialRow entry={entry} course={course} key={entry.id} mark={mark}
      task={taskOf(entry)}/>)}</ol>}
    {section.href && <a className="material-source" href={section.href} target="_blank" rel="noreferrer">Buka topik di Moodle <ArrowUpRight size={15} aria-hidden="true"/></a>}
  </details>;
}

function CourseContents({ id, title, tone, tasks, mark }: { id: string; title: string; tone?: number; tasks: Task[]; mark: MarkTask }) {
  const { data, error, retry } = useLibraryData<{ sections: CourseSection[] }>(id);
  const byId = new Map(tasks.map(task => [task.id, task]));
  const courseUrl = `https://lmsslc.polinema.ac.id/course/view.php?id=${id}`;
  return <section aria-label={title} className="course-contents">
    <div className="course-contents-heading"><h2><CourseDot tone={tone}/>{title}</h2><a className="material-source" href={courseUrl} target="_blank" rel="noreferrer">
      Buka kelas di Moodle <ArrowUpRight size={15} aria-hidden="true"/></a></div>
    {error ? <LoadProblem message={error} retry={retry}/> : !data ? <div className="topic-skeleton">
      <p className="library-feedback" role="status">Memuat daftar topik dari Moodle…</p>
      <div aria-hidden="true"><i/><i/><i/><i/></div></div> :
      data.sections.length ? <div className="topics">{data.sections.map(section => <Topic key={section.id} section={section} course={id} tasks={byId}
        alone={data.sections.length <= 2} mark={mark}/>)}</div> : <p className="library-feedback">Belum ada isi yang bisa dibuka dari daftar topik kelas ini.</p>}
  </section>;
}

export function CourseLibrary({ snapshot, mark, openSettings }: { snapshot: Snapshot; mark: MarkTask; openSettings: () => void }) {
  // The chosen course lives in the URL (?course=…) so a shared or reloaded link reopens it.
  const [selected, setSelected] = useState(() => 'moodle:' + new URLSearchParams(location.search).get('course'));
  const courses = snapshot.courses.filter(course => /^moodle:[1-9]\d{0,19}$/.test(course.course_key));
  const course = courses.find(entry => entry.course_key === selected) ?? courses[0];
  const tones = courseTones(snapshot.courses);
  // On phones the picker is one sideways-scrolling row, so bring the open course into view.
  const picker = useRef<HTMLDivElement>(null);
  useEffect(() => { picker.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, []);
  const unsent = (key: string) => snapshot.assignments.filter(task => task.course_key === key && taskStatus(task) === 'not_submitted').length;
  function choose(key: string) {
    setSelected(key);
    const url = new URL(location.href);
    url.searchParams.set('course', key.slice(7));
    url.hash = '';
    history.replaceState(null, '', url);
  }
  return <div className="agenda course-library">
    <div className="page-heading"><h1>Materi &amp; tugas</h1></div>
    {snapshot.account.connection !== 'connected' ? <div className="library-feedback">
      <p>Hubungkan akun SIAKAD untuk melihat isi kelas.</p><button type="button" onClick={openSettings}>Buka pengaturan akun</button>
    </div> : course ? <>
      <div className="library-picker" ref={picker} role="group" aria-label="Mata kuliah">
        {courses.map(entry => { const count = unsent(entry.course_key); return <button key={entry.course_key} type="button"
          aria-pressed={entry === course} onClick={() => choose(entry.course_key)}>
          <span><CourseDot tone={tones.key(entry.course_key)}/>{entry.name}</span>{count > 0 && <small>{count} belum dikirim</small>}</button>; })}
      </div>
      <CourseContents key={course.course_key} id={course.course_key.slice(7)} title={course.name} tone={tones.key(course.course_key)} mark={mark}
        tasks={snapshot.assignments.filter(task => task.course_key === course.course_key)}/>
    </> : <p className="library-feedback">Mata kuliah yang tertaut ke Moodle muncul setelah sinkronisasi agenda.</p>}
  </div>;
}
