'use client';

import { useEffect, useId, useRef, useState } from 'react';

/**
 * A destructive action asks once, inline, before it runs. Focus moves to the question when it opens and back to
 * the button when it is cancelled (Batal or Escape), so a keyboard user never loses their place.
 */
export function ConfirmAction({ label, question, detail, confirm, busy, run, className }: {
  label: string; question: string; detail: string; confirm: string; busy: boolean; run: () => unknown; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const toggled = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (toggled.current) (open ? box.current : trigger.current)?.focus();
  }, [open]);
  const toggle = (next: boolean) => { toggled.current = true; setOpen(next); };

  if (!open) return <button ref={trigger} className={className} disabled={busy} onClick={() => toggle(true)}>{label}</button>;
  return <div ref={box} className="confirm" role="group" aria-labelledby={id + 'q'} aria-describedby={id + 'd'} tabIndex={-1}
    onKeyDown={event => { if (event.key === 'Escape' && !busy) toggle(false); }}>
    <strong id={id + 'q'}>{question}</strong><p id={id + 'd'}>{detail}</p>
    <button className="danger" disabled={busy} onClick={() => run()}>{confirm}</button>{' '}
    <button disabled={busy} onClick={() => toggle(false)}>Batal</button>
  </div>;
}
