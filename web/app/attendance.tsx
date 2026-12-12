import { useId, useState, type ReactNode } from 'react';
import { ArrowUpRight, Check } from 'lucide-react';
import { attendanceTerms, type Attendance } from '../../src/academics.ts';
import { COMPENSATION_FACTOR, compensation, type CompensationCheck } from '../../src/compensation.ts';
import { CourseDot } from './course-dot';
import { stamp, type CourseTones } from './model';

// Plain words instead of HH:MM, which read like clock times: 50 mnt, 2 jam, 1 jam 20 mnt.
export const duration = (minutes: number) => {
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  // A no-break space keeps each number with its unit when a narrow column wraps.
  return !minutes ? '0' : [hours && hours + ' jam', rest && rest + ' mnt'].filter(Boolean).join(' ');
};
const columns = [['unexcused', 'Alpa'], ['excused', 'Izin'], ['sick', 'Sakit']] as const;

export function AttendanceSection({ attendance, checks, tones, busy, toggle, status, source }: {
  attendance: Attendance | null | undefined; checks: CompensationCheck[]; tones: CourseTones; busy: boolean;
  toggle: (term: string, title: string, done: boolean) => Promise<boolean>; status: ReactNode; source: string;
}) {
  const id = useId();
  const terms = attendance ? attendanceTerms(attendance) : [];
  const active = terms[terms.length - 1]?.term;
  const [picked, setPicked] = useState(active);
  // Shows a tick at once; the saved state replaces it after the snapshot reloads, or it reverts when saving fails.
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const mark = async (term: string, title: string, done: boolean) => {
    const key = term + '\n' + title;
    setPending(state => ({ ...state, [key]: done }));
    await toggle(term, title, done);
    setPending(({ [key]: _, ...rest }) => rest);
  };
  // A new sync can change the list; fall back to the active semester when the picked one is gone.
  const shown = terms.find(term => term.term === picked) ?? terms[terms.length - 1] ?? null;

  const owedNow = terms.length > 1 ? compensation(terms[terms.length - 2], checks) : null;
  const list = shown && compensation(shown, checks);
  const shownIndex = shown ? terms.indexOf(shown) : -1;
  const paidIn = shownIndex >= 0 && shownIndex < terms.length - 1 ? terms[shownIndex + 1].term : 'semester berikutnya';
  const choose = (term: string) => { setPicked(term); document.getElementById(id + 'term')?.focus(); };

  return <section className="attendance" aria-labelledby="attendance-heading">
    <div className="attendance-head">
      <h2 id="attendance-heading">Presensi</h2>
      {terms.length > 1 && <label className="attendance-term" htmlFor={id + 'term'}>Semester
        <select id={id + 'term'} value={shown?.term} onChange={event => setPicked(event.target.value)}>
          {[...terms].reverse().map(term => {
            const left = compensation(term, checks)?.remaining;
            return <option key={term.term} value={term.term}>
              {term.term}{term.term === active ? ' (aktif)' : ''}{left ? ' · kompen belum selesai' : ''}
            </option>;
          })}
        </select>
      </label>}
    </div>

    {owedNow && owedNow.due > 0 && <div className={'compensation-due' + (owedNow.remaining ? '' : ' done')} role="status">
      <p><strong>{owedNow.remaining ? `Sisa kompen semester ini: ${duration(owedNow.remaining)}` : 'Kompen semester ini sudah selesai.'}</strong>
        {' '}Dari alpa {owedNow.term}, total {duration(owedNow.due)}.</p>
      {shown?.term !== owedNow.term && <button type="button" className="link-button" onClick={() => choose(owedNow.term)}>
        Lihat dan centang {owedNow.term}</button>}
    </div>}

    {shown && list && (shown.courses.length ? <>
      <table className="attendance-table">
        <caption>Alpa, izin, dan sakit pada {shown.term} menurut SIAKAD. Setiap alpa dibayar {COMPENSATION_FACTOR}× sebagai
          kompen di {paidIn}. Centang kompen yang sudah selesai, karena SIAKAD tidak selalu menghapus alpa setelah kompen.</caption>
        <thead><tr><th scope="col">Mata kuliah</th>{columns.map(([key, label]) => <th key={key} scope="col">{label}</th>)}
          <th scope="col">Kompen</th></tr></thead>
        <tbody>{shown.courses.map(course => {
          const item = list.items.find(item => item.title === course.title);
          return <tr key={course.title} className={item?.done_at ? 'paid' : undefined}>
            <th scope="row"><CourseDot tone={tones.title(course.title)}/>{course.title}</th>
            {columns.map(([key]) => <td key={key}>{duration(course[key])}</td>)}
            <td className="compensation-cell">{item ? <label title={item.done_at ? 'Selesai ' + stamp(item.done_at) : undefined}>
              <input type="checkbox" checked={pending[list.term + '\n' + item.title] ?? !!item.done_at} disabled={busy}
                aria-label={`Kompen ${course.title} selesai`} onChange={event => void mark(list.term, item.title, event.target.checked)}/>
              <span>{duration(item.due)}{item.done_at && <small><Check size={13} aria-hidden="true"/>Selesai</small>}</span>
            </label> : <span className="none">—</span>}</td>
          </tr>;
        })}</tbody>
        <tfoot><tr><th scope="row">Total</th>
          {columns.map(([key]) => <td key={key}>{duration(shown.courses.reduce((sum, course) => sum + course[key], 0))}</td>)}
          <td className="compensation-cell">{list.due ? list.remaining ? <>{duration(list.remaining)}<small>sisa dari {duration(list.due)}</small></>
            : <>{duration(list.due)}<small><Check size={13} aria-hidden="true"/>Selesai</small></> : '0'}</td>
        </tr></tfoot>
      </table>
    </> : <p>Belum ada catatan alpa, izin, atau sakit pada semester ini.</p>)}
    {status}
    <a className="academic-source" href={source} target="_blank" rel="noreferrer">
      Buka presensi di SIAKAD <ArrowUpRight size={15} aria-hidden="true"/>
    </a>
  </section>;
}
