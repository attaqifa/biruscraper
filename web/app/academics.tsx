import { ArrowUpRight, CircleAlert, Clock3, RefreshCw } from 'lucide-react';
import type { CourseAttendance } from '../../src/academics.ts';
import { courseTones, stamp, wibDate, type AcademicSnapshot, type CourseTones, type Snapshot } from './model';
import { CourseDot } from './course-dot';
import { GradeStats } from './grades';
import { CompensationChecklist } from './compensation';

const columns = [['unexcused', 'Alpa'], ['excused', 'Izin'], ['sick', 'Sakit']] as const;
const date = new Intl.DateTimeFormat('id-ID', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
// Plain words instead of HH:MM, which read like clock times: 50 mnt, 2 jam, 1 jam 20 mnt.
const duration = (minutes: number) => {
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  // A no-break space keeps each number with its unit when a narrow column wraps.
  return !minutes ? '0' : [hours && hours + '\u00a0jam', rest && rest + '\u00a0mnt'].filter(Boolean).join(' ');
};
const campus = 'https://siakad.polinema.ac.id/mahasiswa/';

function AttendanceTable({ courses, tones }: { courses: CourseAttendance[]; tones: CourseTones }) {
  return <table className="attendance-table">
    <caption>Total waktu alpa, izin, dan sakit per mata kuliah menurut catatan presensi SIAKAD.</caption>
    <thead><tr><th scope="col">Mata kuliah</th>{columns.map(([key, label]) => <th key={key} scope="col">{label}</th>)}</tr></thead>
    <tbody>{courses.map(course => <tr key={course.title}>
      <th scope="row"><CourseDot tone={tones.title(course.title)}/>{course.title}</th>
      {columns.map(([key]) => <td key={key}>{duration(course[key])}</td>)}
    </tr>)}</tbody>
    <tfoot><tr><th scope="row">Total</th>
      {columns.map(([key]) => <td key={key}>{duration(courses.reduce((sum, course) => sum + course[key], 0))}</td>)}
    </tr></tfoot>
  </table>;
}

function ReadStatus({ result, connected, working }: {
  result?: AcademicSnapshot<unknown>; connected: boolean; working: boolean;
}) {
  if (result?.checked_at) return <p className="academic-checked">
    {result.failed ? 'Pembaruan gagal. Data terakhir diperiksa ' : 'Terakhir diperiksa '}{stamp(result.checked_at)}.
  </p>;
  if (working) return <p>Sedang mengambil data dari SIAKAD.</p>;
  if (result?.failed) return <p>Data belum berhasil dibaca. Periksa langsung di SIAKAD.</p>;
  return <p>{connected ? 'Perbarui untuk mengambil data dari SIAKAD.' : 'Aktifkan sinkronisasi untuk mengambil data.'}</p>;
}

export function Academics({ snapshot, disabled, busy, retry, openSettings, refresh, toggleCompensation }: {
  snapshot: Snapshot; disabled: boolean; busy: boolean; retry: boolean; openSettings: () => void; refresh: () => void;
  toggleCompensation: (term: string, title: string, done: boolean) => Promise<boolean>;
}) {
  const attendance = snapshot.academics?.attendance;
  const krs = snapshot.academics?.krs;
  const grades = snapshot.academics?.grades;
  const connected = snapshot.account.connection === 'connected';
  const working = snapshot.account.sync === 'running' || snapshot.account.sync === 'queued';
  const stopped = !working && snapshot.account.sync === 'failed';
  const today = wibDate(Date.now());
  const printStatus = krs?.data && (today < krs.data.print_starts_on ? 'Belum dibuka'
    : today > krs.data.print_ends_on ? 'Sudah berakhir' : 'Sedang dibuka');
  const term = snapshot.schedule?.week?.term ?? attendance?.data?.term ?? krs?.data?.term;

  return <div className="agenda academics">
    <div className="page-heading agenda-heading">
      <h1>Akademik</h1>
      <button className={connected ? 'agenda-refresh' : 'primary'} onClick={connected ? refresh : openSettings} disabled={disabled && connected}>
        <RefreshCw size={16} aria-hidden="true"/>
        <span>{connected ? retry ? 'Coba perbarui lagi' : working ? 'Memperbarui…' : 'Perbarui sekarang'
          : snapshot.account.connection === 'reconnect' ? 'Hubungkan kembali' : 'Aktifkan sinkronisasi'}</span>
      </button>
      <p>{term ?? 'Presensi, KRS, dan nilai dari SIAKAD'}</p>
      {(working || stopped) && <p role="status" className={'sync-status' + (stopped ? ' warn' : '')}>
        {stopped ? <CircleAlert size={15} aria-hidden="true"/> : <Clock3 size={15} aria-hidden="true"/>}
        <span>{working ? 'Pembaruan sedang berjalan.' : 'Pembaruan terhenti. Coba perbarui lagi.'}</span>
      </p>}
    </div>
    <div className="academics-grid">
      <section className="attendance" aria-labelledby="attendance-heading">
        <h2 id="attendance-heading">Presensi</h2>
        {attendance?.data && <>
          {attendance.data.term !== term && <p>{attendance.data.term}</p>}
          {attendance.data.courses.length ? <AttendanceTable courses={attendance.data.courses} tones={courseTones(snapshot.courses)}/>
            : <p>Belum ada catatan alpa, izin, atau sakit pada semester ini.</p>}
        </>}
        <ReadStatus result={attendance} connected={connected} working={working}/>
        <a className="academic-source" href={campus + 'presensi/index/gm/akademik'} target="_blank" rel="noreferrer">
          Buka presensi di SIAKAD <ArrowUpRight size={15} aria-hidden="true"/>
        </a>
      </section>
      <section className="academic-krs" aria-labelledby="krs-heading">
        <h2 id="krs-heading">Kartu Rencana Studi</h2>
        {krs?.data?.term && krs.data.term !== term && <p>{krs.data.term}</p>}
        {krs?.data && <dl>
          <div><dt>Periode cetak</dt><dd>{date.formatRange(new Date(krs.data.print_starts_on), new Date(krs.data.print_ends_on))}
            <small>{printStatus}</small></dd></div>
        </dl>}
        <ReadStatus result={krs} connected={connected} working={working}/>
        <a className="academic-source" href={campus + 'krs/index/gm/akademik'} target="_blank" rel="noreferrer">
          Buka KRS di SIAKAD <ArrowUpRight size={15} aria-hidden="true"/>
        </a>
      </section>
    </div>
    <CompensationChecklist previous={attendance?.data?.previous} checks={snapshot.compensation ?? []}
      tones={courseTones(snapshot.courses)} duration={duration} busy={busy} toggle={toggleCompensation}/>
    <section className="grades" aria-labelledby="grades-heading">
      <h2 id="grades-heading">Nilai dan IPK</h2>
      {grades?.data && <GradeStats grades={grades.data}/>}
      <ReadStatus result={grades} connected={connected} working={working}/>
      <a className="academic-source" href={campus + 'akademik/index/gm/akademik'} target="_blank" rel="noreferrer">
        Buka nilai di SIAKAD <ArrowUpRight size={15} aria-hidden="true"/>
      </a>
    </section>
  </div>;
}
