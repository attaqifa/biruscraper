import { compensation, type CompensationCheck } from '../../src/compensation.ts';
import type { TermAttendance } from '../../src/academics.ts';
import { CourseDot } from './course-dot';
import { stamp, type CourseTones } from './model';

export function CompensationChecklist({ previous, checks, tones, duration, busy, toggle }: {
  previous: TermAttendance | null | undefined; checks: CompensationCheck[]; tones: CourseTones;
  duration: (minutes: number) => string; busy: boolean;
  toggle: (term: string, title: string, done: boolean) => Promise<boolean>;
}) {
  const list = compensation(previous, checks);
  if (!list) return null;
  return <section className="compensation" aria-labelledby="compensation-heading">
    <h2 id="compensation-heading">Kompensasi</h2>
    <p>Alpa semester {list.term} dilipatgandakan menjadi jam kompen semester ini.
      Centang mata kuliah yang kompennya sudah selesai, karena alpa di SIAKAD tidak selalu dihapus setelah kompen.</p>
    {list.items.length ? <>
      <p role="status" className="compensation-total">
        {list.remaining ? <>Sisa kompen <strong>{duration(list.remaining)}</strong> dari {duration(list.due)}.</>
          : <strong>Semua kompen sudah selesai.</strong>}
      </p>
      <ul className="compensation-list">{list.items.map(item => <li key={item.title}>
        <label>
          <input type="checkbox" checked={!!item.done_at} disabled={busy}
            onChange={event => void toggle(list.term, item.title, event.target.checked)}/>
          <span><CourseDot tone={tones.title(item.title)}/>{item.title}
            <small>Alpa {duration(item.unexcused)} → kompen {duration(item.due)}
              {item.done_at && <> · selesai {stamp(item.done_at)}</>}</small></span>
        </label>
      </li>)}</ul>
    </> : <p>Tidak ada alpa pada semester {list.term}, jadi tidak ada kompen.</p>}
  </section>;
}
