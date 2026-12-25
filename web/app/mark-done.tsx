'use client';

import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type { Task } from './model';

export type MarkTask = (id: string, done: boolean) => Promise<boolean>;
const holdMs = 800; // Same length as the fill of .hold in style.css.

// For work handed in outside Moodle. Marking takes a short hold so a stray tap changes nothing; undoing is one tap.
export function MarkDone({ task, mark }: { task: Task; mark: MarkTask }) {
  const [holding, setHolding] = useState(false);
  const [touched, setTouched] = useState(false); // After the first press the label says to hold, so a short tap explains itself.
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (task.submission === 'submitted') return null;

  async function save(done: boolean) {
    setHolding(false); setTouched(false); setSaving(true); setFailed(false);
    const saved = await mark(task.id, done);
    setSaving(false); setFailed(!saved);
  }
  function start() {
    if (saving) return;
    clearTimeout(timer.current);
    setHolding(true); setTouched(true);
    timer.current = window.setTimeout(() => void save(true), holdMs);
  }
  function stop() { clearTimeout(timer.current); setHolding(false); }
  const holdKey = (key: string) => key === 'Enter' || key === ' ';

  return <div className="mark-done">
    {/* Separate keys: a finger still down after saving must not land on the undo button. */}
    {task.marked_at ? <button key="undo" type="button" aria-label="Batalkan tanda selesai" disabled={saving} onClick={() => void save(false)}>{saving ? 'Menyimpan…' : 'Batalkan'}</button>
      : <button key="hold" type="button" title="Tahan untuk menandai selesai" className={'hold' + (holding ? ' holding' : '')} disabled={saving}
        onPointerDown={event => { if (event.button === 0) start(); }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
        onContextMenu={event => event.preventDefault()} onBlur={stop}
        onKeyDown={event => { if (!holdKey(event.key)) return; event.preventDefault(); if (!event.repeat) start(); }}
        onKeyUp={event => { if (!holdKey(event.key)) return; event.preventDefault(); stop(); }}
        // Screen readers activate a button without any pointer or key press; they cannot hold, so that counts as a yes.
        onClick={event => { if (event.detail === 0) void save(true); }}>
        <Check size={13} aria-hidden="true"/><span>{saving ? 'Menyimpan…' : touched ? 'Tahan sebentar' : 'Tandai selesai'}</span></button>}
    {failed && <p role="alert">Belum tersimpan. Coba lagi.</p>}
  </div>;
}
