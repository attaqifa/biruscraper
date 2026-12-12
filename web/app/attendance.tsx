import { useId, useState, type ReactNode } from 'react';
import { ArrowUpRight, Check } from 'lucide-react';
import { attendanceTerms, type Attendance } from '../../src/academics.ts';
import { compensation, compensationOwed, type CompensationCheck } from '../../src/compensation.ts';
import { CourseDot } from './course-dot';
import { stamp, type CourseTones } from './model';

// Campus counts absence and kompen in jam pelajaran (JP), not clock hours. SIAKAD stores minutes as H:MM, and one
// JP is a 50-minute slot of the class schedule (07.00–07.50), so 1:40 in SIAKAD is 2 JP.
export const LESSON_MINUTES = 50;
const number = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
// A no-break space keeps the number with its unit when a narrow column wraps.
export const lessons = (minutes: number) => !minutes ? '0' : number.format(minutes / LESSON_MINUTES) + '\u00a0JP';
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
  const list = shown && compensation(terms, terms.indexOf(shown), checks);
  const owed = compensationOwed(terms, checks);
  const choose = (term: string) => { setPicked(term); document.getElementById(id + 'term')?.focus(); };

  return <section className="attendance" aria-labelledby="attendance-heading">
    <div className="attendance-head">
      <h2 id="attendance-heading">Presensi</h2>
      {terms.length > 1 && <label className="attendance-term" htmlFor={id + 'term'}>Semester
        <select id={id + 'term'} value={shown?.term} onChange={event => setPicked(event.target.value)}>
          {terms.map((term, index) => ({ term, list: compensation(terms, index, checks)! })).reverse().map(({ term, list }) =>
            <option key={term.term} value={term.term}>
              {term.term}{list.upcoming ? ' (aktif)' : list.remaining ? ' · kompen belum lunas' : ''}
            </option>)}
        </select>
      </label>}
    </div>

    {owed.due > 0 && <div className={'compensation-due' + (owed.remaining ? '' : ' done')} role="status" aria-label="Kompen semester ini">
      <p className="compensation-due-total">{owed.remaining
        ? <>Kompen yang harus dibayar semester ini: <strong>{lessons(owed.remaining)}</strong></>
        : <><Check size={16} aria-hidden="true"/> Semua kompen sudah lunas.</>}</p>
      {owed.remaining > 0 && <>
        <ul>{owed.lists.filter(list => list.remaining).map(list => <li key={list.term}>
          <span>Dari alpa {list.term}: <strong>{lessons(list.remaining)}</strong>
            {list.late ? ` (×${2 ** (list.late + 1)}, telat ${list.late} semester)` : ' (×2)'}</span>
          {shown?.term !== list.term && <button type="button" className="link-button" onClick={() => choose(list.term)}>
            Buka {list.term}</button>}
        </li>)}</ul>
        <p className="compensation-warning">Kalau belum lunas sampai semester depan, sisa ini berlipat jadi <strong>{lessons(owed.next)}</strong>.</p>
      </>}
    </div>}

    <details className="compensation-rule">
      <summary>Cara menghitung kompen</summary>
      <ol>
        <li>Alpa di satu semester dibayar <strong>2×</strong> sebagai kompen di semester berikutnya.</li>
        <li>Setiap semester kompen belum lunas, jumlahnya <strong>berlipat 2× lagi</strong> (×4, ×8, …).</li>
        <li>Centang mata kuliah yang kompennya sudah lunas. Jumlahnya berhenti berlipat. Centang ini perlu karena SIAKAD
          tidak selalu menghapus alpa setelah kompen.</li>
      </ol>
      <p>Contoh: alpa 2 JP → kompen 4 JP di semester berikutnya → 8 JP kalau belum lunas → 16 JP.</p>
      <p>Satuannya jam pelajaran (JP): 1 JP = {LESSON_MINUTES} menit sesuai jadwal kuliah.</p>
    </details>

    {shown && list && (shown.courses.length ? <table className="attendance-table">
      <caption>{list.upcoming ? 'Semester aktif. Alpa di semester ini menjadi kompen 2× di semester depan.'
        : list.late ? `Kompen dari alpa ${shown.term} yang belum lunas sudah berlipat ${list.late}× sampai ${active}.`
        : `Kompen dari alpa ${shown.term} dibayar 2× di ${active}. Centang yang sudah lunas.`}</caption>
      <thead><tr><th scope="col">Mata kuliah</th>{columns.map(([key, label]) => <th key={key} scope="col">{label}</th>)}
        <th scope="col">{list.upcoming ? 'Kompen nanti' : 'Kompen'}</th></tr></thead>
      <tbody>{shown.courses.map(course => {
        const item = list.items.find(item => item.title === course.title);
        const paid = !!item && (pending[list.term + '\n' + item.title] ?? !!item.done_at);
        return <tr key={course.title} className={paid ? 'paid' : undefined}>
          <th scope="row"><CourseDot tone={tones.title(course.title)}/>{course.title}</th>
          {columns.map(([key]) => <td key={key}>{lessons(course[key])}</td>)}
          <td className="compensation-cell">{!item ? <span className="none">—</span>
            : list.upcoming ? <span>{lessons(item.due)}<small>×2 semester depan</small></span>
            : <label title={item.done_at ? 'Dicentang ' + stamp(item.done_at) : undefined}>
              <input type="checkbox" checked={paid} disabled={busy} aria-label={`Kompen ${course.title} lunas`}
                onChange={event => void mark(list.term, item.title, event.target.checked)}/>
              <span>{lessons(item.due)}{item.done_at
                ? <small className="ok"><Check size={13} aria-hidden="true"/>Lunas ×{item.factor}</small>
                : <small className={item.factor > 2 ? 'late' : undefined}>×{item.factor}</small>}</span>
            </label>}</td>
        </tr>;
      })}</tbody>
      <tfoot><tr><th scope="row">Total</th>
        {columns.map(([key]) => <td key={key}>{lessons(shown.courses.reduce((sum, course) => sum + course[key], 0))}</td>)}
        <td className="compensation-cell">{!list.due ? '0' : list.upcoming ? <>{lessons(list.due)}<small>nanti</small></>
          : list.remaining ? <>{lessons(list.remaining)}<small>sisa dari {lessons(list.due)}</small></>
          : <>{lessons(list.due)}<small className="ok"><Check size={13} aria-hidden="true"/>Lunas</small></>}</td>
      </tr></tfoot>
    </table> : <p>Belum ada catatan alpa, izin, atau sakit pada semester ini.</p>)}
    {status}
    <a className="academic-source" href={source} target="_blank" rel="noreferrer">
      Buka presensi di SIAKAD <ArrowUpRight size={15} aria-hidden="true"/>
    </a>
  </section>;
}
