'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, BookMarked, CalendarDays, ChevronDown, Eye, EyeOff, GraduationCap, LockKeyhole, Settings2 } from 'lucide-react';
import { AgentAccess } from './agent-access';
import { Agenda } from './agenda';
import { Academics } from './academics';
import { CourseLibrary } from './course-library';
import { TelegramReminders } from './telegram-reminders';
import { ThemeSetting } from './theme-setting';
import { type Snapshot } from './model';

class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
async function request(path: string, input?: object) {
  const response = await fetch(path, { method: input ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin',
    ...(input ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) } : {}) });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new ApiError(response.status, error.error ?? (response.status === 404 ? 'Layanan ini sedang tidak tersedia. Coba lagi beberapa saat lagi.' : 'Permintaan belum berhasil. Silakan coba lagi.'));
  }
  return response.status === 204 ? null : response.json();
}
const message = (e: unknown) => e instanceof ApiError ? e.message : 'Koneksi terputus. Periksa jaringan lalu coba lagi.';

// Each view has its own URL (?view=…) so the back button and shared links land on the right page.
type View = 'agenda' | 'materials' | 'academics' | 'settings';
const slugs: Record<View, string> = { agenda: '', materials: 'materi', academics: 'akademik', settings: 'akun' };
const viewFromUrl = () => {
  const slug = new URLSearchParams(location.search).get('view');
  return (Object.keys(slugs) as View[]).find(view => slug && slugs[view] === slug) ?? 'agenda';
};
const viewUrl = (view: View) => slugs[view] ? '?view=' + slugs[view] : location.pathname;

function Brand() {
  // Agenda rows: the dotted top row is the nearest deadline, later rows fade. Same drawing as icon.svg.
  return <span className="brand"><svg className="mark" viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="3.2" strokeLinecap="round"><circle cx="9.5" cy="10" r="2.6" fill="currentColor" stroke="none"/>
    <path d="M15 10h9"/><path d="M8.5 16.5H22" opacity=".72"/><path d="M8.5 23H18" opacity=".45"/></svg>Biruscraper</span>;
}
type Action = (input: Record<string, unknown>) => Promise<boolean>;
function Credentials({ link = false, busy, action }: { link?: boolean; busy: boolean; action: Action }) {
  const [visible, show] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const ok = await action({ action: link ? 'link' : 'login', nim: String(fields.get('nim')).trim(), password: fields.get('password'),
      ...(link ? {} : { autoSync: fields.has('consent') }) });
    if (ok) form.reset();
  }
  return <form onSubmit={submit} className="credentials">
    <label>NIM<input name="nim" inputMode="numeric" autoComplete="username" pattern="[0-9]{1,30}" maxLength={30} placeholder="Masukkan NIM" required/></label>
    <label>Kata sandi SIAKAD<span className="password"><input name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" maxLength={256} required placeholder="Masukkan kata sandi"/>
      <button type="button" className="eye" aria-label={visible ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'} onClick={() => show(!visible)}>{visible ? <EyeOff/> : <Eye/>}</button></span></label>
    <label className="choice"><input type="checkbox" name="consent" required={link}/><span><strong>Izinkan sinkronisasi</strong><small>Kata sandi disimpan terenkripsi agar agenda, presensi, dan KRS diperbarui otomatis.</small></span></label>
    <button className="primary" disabled={busy}>{busy ? 'Memeriksa akun…' : link ? 'Hubungkan akun' : 'Masuk dengan SIAKAD'}<ArrowRight size={18}/></button>
  </form>;
}

function Cover() {
  return <div className="cover"><div className="folio" aria-hidden="true"><i/><i/><i/><span className="spine"/><span className="folio-lines"/></div>
    <div><p className="cover-title">Agenda kuliah</p><p>Jadwal kuliah, tenggat, dan status pengumpulan tugas.</p></div></div>;
}

export default function Page() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<View>('agenda');
  const [confirmDisconnect, confirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [workerFailed, setWorkerFailed] = useState(false);
  const sequence = useRef(0);
  const actionLock = useRef(false);
  const worker = useRef(false);
  const load = useCallback(async () => {
    const id = ++sequence.current;
    try {
      const data: Snapshot = await request('/api/member');
      if (id === sequence.current) setSnapshot(data);
    } catch (e) {
      if (id !== sequence.current) return;
      if (e instanceof ApiError && (e.status === 401 || e.status === 404)) {
        setSnapshot(null); confirm(false);
      } else setError(message(e));
    } finally { if (id === sequence.current) setLoaded(true); }
  }, []);
  useEffect(() => {
    void load();
    const restore = (event: PageTransitionEvent) => { if (event.persisted) { setSnapshot(null); setLoaded(false); void load(); } };
    const recheck = () => { if (document.visibilityState === 'visible') void load(); };
    window.addEventListener('pageshow', restore);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      sequence.current++;
      window.removeEventListener('pageshow', restore);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [load]);
  useEffect(() => {
    const sync = () => { setView(viewFromUrl()); confirm(false); };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const working = snapshot?.account.sync === 'queued' || snapshot?.account.sync === 'running';
  useEffect(() => {
    if (!working || workerFailed) return;
    let active = true;
    async function wake() {
      if (worker.current || !active) return;
      worker.current = true;
      try { await request('/api/member-sync', {}); }
      catch (e) { if (active) { setError(message(e)); setWorkerFailed(true); } }
      finally { worker.current = false; if (active) void load(); }
    }
    void wake();
    const updates = window.setInterval(load, 4000);
    const retry = window.setInterval(wake, 15000);
    return () => { active = false; clearInterval(updates); clearInterval(retry); };
  }, [working, workerFailed, load]);

  const action: Action = async input => {
    if (actionLock.current) return false;
    actionLock.current = true;
    setBusy(true); setError(''); ++sequence.current;
    try {
      await request('/api/member', input);
      if (input.action === 'logout') { ++sequence.current; setSnapshot(null); setView('agenda'); history.replaceState(null, '', viewUrl('agenda')); }
      else { if (input.action === 'link') navigate('agenda'); await load(); }
      confirm(false); setWorkerFailed(false);
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401 && input.action !== 'login' && input.action !== 'link') await load();
      setError(message(e)); return false;
    } finally { setBusy(false); actionLock.current = false; }
  };
  const warning = error && <div role="alert" className="warning">{error}</div>;
  function navigate(next: View) {
    setView(next); confirm(false);
    if (next !== viewFromUrl()) history.pushState(null, '', viewUrl(next));
  }
  const disabled = busy || (working && !workerFailed);
  const refresh = () => action({ action: 'refresh' });
  return <><a href="#main" className="skip">Langsung ke konten</a><header className="top"><div className="wrap top-inner"><Brand/>
    {snapshot && <nav aria-label="Menu utama">
      <button aria-current={view === 'agenda' ? 'page' : undefined} onClick={() => navigate('agenda')}><CalendarDays aria-hidden="true"/>Agenda</button>
      <button aria-current={view === 'materials' ? 'page' : undefined} onClick={() => navigate('materials')}><BookMarked aria-hidden="true"/>Materi</button>
      <button aria-current={view === 'academics' ? 'page' : undefined} onClick={() => navigate('academics')}><GraduationCap aria-hidden="true"/>Akademik</button>
      <button aria-current={view === 'settings' ? 'page' : undefined} onClick={() => navigate('settings')}><Settings2 aria-hidden="true"/>Akun</button></nav>}
    {!snapshot && <span className="header-note">Untuk mahasiswa Polinema</span>}</div></header>
    <main id="main" className="wrap">
      {!loaded ? <p role="status" className="loading">Memeriksa sesi…</p> : !snapshot ?
        <section className="login"><Cover/><div className="login-form"><LockKeyhole className="title-icon"/><h1>Masuk ke agenda</h1><p>Gunakan akun SIAKAD Polinema milikmu.</p>
          {warning}<Credentials busy={busy} action={action}/>
          <p className="trust">Biruscraper hanya membaca data kampus dan tidak pernah mengirim tugas atas namamu.</p>
          <details className="data-note"><summary>Bagaimana data saya disimpan? <ChevronDown size={16} aria-hidden="true"/></summary>
            <ul><li>Tanpa izin sinkronisasi, kata sandi hanya dipakai sekali untuk memeriksa akun di SIAKAD dan tidak disimpan. Agenda baru terisi setelah sinkronisasi diaktifkan di Akun.</li>
              <li>Dengan izin, NIM dan kata sandi dienkripsi (AES-256) sebelum disimpan dan hanya dibuka di server untuk membaca data dari SIAKAD dan Moodle.</li>
              <li>Putuskan koneksi di Akun kapan saja untuk menghapus kata sandi tersimpan. Data yang sudah terbaca tetap bisa dilihat.</li></ul></details></div></section> :
        view === 'settings' ? <section className="settings">
          <h1>Pengaturan akun</h1>{warning}<section><h2>Koneksi SIAKAD</h2>
          {snapshot.account.connection === 'connected' ? <><p>Kredensial tersimpan secara terenkripsi untuk memperbarui agenda, presensi, dan KRS.</p>
            {confirmDisconnect ? <div className="confirm"><strong>Putuskan koneksi SIAKAD?</strong><p>Kredensial tersimpan akan dihapus dan pembaruan dihentikan. Data terakhir tetap bisa dibaca.</p><button className="danger" disabled={busy} onClick={() => action({ action: 'disconnect' })}>Ya, putuskan koneksi</button> <button onClick={() => confirm(false)}>Batal</button></div> :
              <button onClick={() => confirm(true)}>Putuskan koneksi</button>}</> :
            <><p>{snapshot.account.connection === 'reconnect' ? 'SIAKAD meminta verifikasi ulang. Masukkan akun yang sama untuk melanjutkan.' : 'Hubungkan akun untuk memperbarui agenda, presensi, dan KRS.'}</p>
              <Credentials link busy={busy} action={action}/></>}</section>
          <AgentAccess request={request} message={message}/>
          <TelegramReminders request={request} message={message}/>
          <ThemeSetting/>
          <section><h2>Sesi perangkat</h2><p>Keluar mengakhiri sesi Biruscraper di perangkat ini.</p><button disabled={busy} onClick={() => action({ action: 'logout' })}>Keluar</button></section></section> :
        <>{warning}{view === 'materials' ? <CourseLibrary snapshot={snapshot} openSettings={() => navigate('settings')}/>
          : view === 'academics'
          ? <Academics snapshot={snapshot} openSettings={() => navigate('settings')} refresh={refresh} disabled={disabled} retry={workerFailed}/>
          : <Agenda data={snapshot} openSettings={() => navigate('settings')} refresh={refresh} disabled={disabled} retry={workerFailed}/>}</>}
    </main></>;
}
