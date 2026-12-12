import { ArrowUpRight, CircleAlert, Clock3, RefreshCw } from 'lucide-react';
import { courseTones, stamp, wibDate, type AcademicSnapshot, type Snapshot } from './model';
import { GradeStats } from './grades';
import { AttendanceSection } from './attendance';

const date = new Intl.DateTimeFormat('id-ID', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const campus = 'https://siakad.polinema.ac.id/mahasiswa/';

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
      <AttendanceSection attendance={attendance?.data} checks={snapshot.compensation ?? []} tones={courseTones(snapshot.courses)}
        busy={busy} toggle={toggleCompensation} source={campus + 'presensi/index/gm/akademik'}
        status={<ReadStatus result={attendance} connected={connected} working={working}/>}/>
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
