'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, Download } from 'lucide-react';
import { saveDownload } from './download';
import { MarkDone, type MarkTask } from './mark-done';
import { stamp, type Task } from './model';

type Attachment = { id: string; name: string };
type Detail = { instructions: string; attachments: Attachment[] };

async function assignmentRequest(id: string, signal?: AbortSignal, file?: string) {
  const params = new URLSearchParams({ id });
  if (file) params.set('file', file);
  const response = await fetch('/api/assignment?' + params, { signal, cache: 'no-store' });
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new Error(problem?.error ?? 'Moodle belum merespons. Coba lagi.');
  }
  return response;
}

export const gradeLabel = (text: string) => ({ 'not graded': 'Belum dinilai', graded: 'Sudah dinilai' })[text.toLowerCase()] ?? text;

export function TaskDetail({ task, href, mark, openSettings }: { task: Task; href: string; mark: MarkTask; openSettings?: () => void }) {
  const [detail, setDetail] = useState<Detail>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [downloading, setDownloading] = useState<string>();
  const [downloadError, setDownloadError] = useState('');

  useEffect(() => {
    if (openSettings) return;
    const controller = new AbortController();
    assignmentRequest(task.id, controller.signal).then(response => response.json()).then(setDetail, error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [task.id, retry, openSettings]);

  async function download(file: Attachment) {
    setDownloading(file.id);
    setDownloadError('');
    try {
      const response = await assignmentRequest(task.id, undefined, file.id);
      await saveDownload(response, file.name);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : 'Lampiran belum berhasil diunduh. Coba lagi.');
    } finally {
      setDownloading(undefined);
    }
  }

  const facts = [task.due_at && 'Tenggat ' + stamp(task.due_at), task.grading_text && gradeLabel(task.grading_text)].filter(Boolean);
  return <div className="task-detail">
    <div className="task-detail-source"><a href={href} target="_blank" rel="noreferrer">Buka di Moodle <ArrowUpRight aria-hidden="true" size={14}/></a>
      <small>Diperiksa {stamp(task.checked_at)}</small></div>
    <MarkDone task={task} mark={mark}/>
    {!!facts.length && <p>{facts.join(' · ')}</p>}
    {openSettings ? <><p>Hubungkan akun SIAKAD untuk membaca instruksi dan mengunduh lampiran.</p>
      <button type="button" onClick={openSettings}>Buka pengaturan akun</button></> :
      error ? <><p role="alert">{error}</p><button type="button" onClick={() => { setError(''); setRetry(retry + 1); }}>Coba lagi</button></> :
      detail ? <>
        <h3>Instruksi tugas</h3>
        <p className="task-instructions">{detail.instructions || 'Moodle tidak mencantumkan instruksi tertulis.'}</p>
        <h3>Lampiran</h3>
        {detail.attachments.length ? <ul className="task-attachments">
          {detail.attachments.map(file => <li key={file.id}><button type="button" disabled={!!downloading} onClick={() => void download(file)}>
            <Download aria-hidden="true" size={16}/><span>{downloading === file.id ? 'Mengunduh ' : 'Unduh '}{file.name}</span>
          </button></li>)}
        </ul> : <p>Tidak ada lampiran pada tugas ini.</p>}
        {downloadError && <p role="alert">{downloadError}</p>}
      </> : <p role="status">Memuat instruksi dan lampiran dari Moodle…</p>}
  </div>;
}
