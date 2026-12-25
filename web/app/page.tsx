'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { ArrowRight, BookMarked, CalendarDays, ChevronDown, Eye, EyeOff, GraduationCap, ListTodo, LockKeyhole, LogOut, School, Settings2 } from 'lucide-react';
import { AgentAccess } from './agent-access';
import { Agenda } from './agenda';
import { Academics } from './academics';
import { ConfirmAction } from './confirm-action';
import { CourseLibrary } from './course-library';
import { SettingRow } from './setting-row';
import { TelegramReminders } from './telegram-reminders';
import { ThemeSetting } from './theme-setting';
import { SchedulePage } from './weekly-schedule';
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
type View = 'agenda' | 'schedule' | 'materials' | 'academics' | 'settings';
const slugs: Record<View, string> = { agenda: '', schedule: 'jadwal', materials: 'materi', academics: 'akademik', settings: 'akun' };
const viewFromUrl = () => {
  const slug = new URLSearchParams(location.search).get('view');
  return (Object.keys(slugs) as View[]).find(view => slug && slugs[view] === slug) ?? 'agenda';
};
const viewUrl = (view: View) => slugs[view] ? '?view=' + slugs[view] : location.pathname;
const titles: Record<View, string> = { agenda: 'Agenda', schedule: 'Jadwal kuliah', materials: 'Materi & tugas', academics: 'Akademik', settings: 'Akun' };

function Brand() {
  // Agenda rows: the dotted top row is the nearest deadline, later rows fade. Same drawing as icon.svg.
  return <span className="brand"><svg className="mark" viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="3.2" strokeLinecap="round"><circle cx="9.5" cy="10" r="2.6" fill="currentColor" stroke="none"/>
    <path d="M15 10h9"/><path d="M8.5 16.5H22" opacity=".72"/><path d="M8.5 23H18" opacity=".45"/></svg>Biruscraper</span>;
}
type Action = (input: Record<string, unknown>) => Promise<boolean>;
type Field = 'nim' | 'password' | 'consent';
function Credentials({ link = false, busy, action }: { link?: boolean; busy: boolean; action: Action }) {
  const [visible, show] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const id = useId();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const nim = String(fields.get('nim') ?? '').trim();
    // Checked here instead of by the browser so each message is in Indonesian, sits under its field and keeps what was typed.
    const found: Partial<Record<Field, string>> = {};
    if (!nim) found.nim = 'Masukkan NIM.';
    else if (!/^[0-9]{1,30}$/.test(nim)) found.nim = 'NIM hanya berisi angka, tanpa spasi atau huruf.';
    if (!fields.get('password')) found.password = 'Masukkan kata sandi SIAKAD.';
    if (link && !fields.has('consent')) found.consent = 'Centang izin sinkronisasi untuk menghubungkan akun.';
    setErrors(found);
    const first = (['nim', 'password', 'consent'] as const).find(name => found[name]);
    if (first) { (form.elements.namedItem(first) as HTMLInputElement).focus(); return; }
    const ok = await action({ action: link ? 'link' : 'login', nim, password: fields.get('password'),
      ...(link ? {} : { autoSync: fields.has('consent') }) });
    if (ok) form.reset();
  }
  const field = (name: Field) => ({ name, 'aria-invalid': errors[name] ? true : undefined, 'aria-describedby': errors[name] ? id + name : undefined });
  const note = (name: Field) => errors[name] && <small className="field-error" id={id + name}>{errors[name]}</small>;
  const clear = (event: FormEvent<HTMLFormElement>) => {
    const name = (event.target as HTMLInputElement).name as Field;
    if (errors[name]) setErrors({ ...errors, [name]: undefined });
  };
  return <form onSubmit={submit} onChange={clear} noValidate className="credentials">
    <label>NIM<input {...field('nim')} inputMode="numeric" autoComplete="username" pattern="[0-9]{1,30}" maxLength={30} placeholder="Masukkan NIM" required/></label>{note('nim')}
    <label>Kata sandi SIAKAD<span className="password"><input {...field('password')} type={visible ? 'text' : 'password'} autoComplete="current-password" maxLength={256} required placeholder="Masukkan kata sandi"/>
      <button type="button" className="eye" aria-label={visible ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'} onClick={() => show(!visible)}>{visible ? <EyeOff/> : <Eye/>}</button></span></label>{note('password')}
    <label className="choice"><input type="checkbox" {...field('consent')} required={link}/><span><strong>Izinkan sinkronisasi</strong><small>{!link && <b>Tanpa izin ini, agenda tidak akan terisi. </b>}Kata sandi disimpan terenkripsi agar agenda, presensi, dan nilai diperbarui otomatis.</small></span></label>{note('consent')}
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
        setSnapshot(null);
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
    const sync = () => setView(viewFromUrl());
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  // The tab title names the open page, so a history list or a row of tabs tells them apart.
  const signedIn = !!snapshot;
  useEffect(() => {
    if (loaded) document.title = (signedIn ? titles[view] : 'Masuk') + ' · Biruscraper';
  }, [loaded, signedIn, view]);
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
      setWorkerFailed(false);
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401 && input.action !== 'login' && input.action !== 'link') await load();
      setError(message(e)); return false;
    } finally { setBusy(false); actionLock.current = false; }
  };
  const warning = error && <div role="alert" className="warning">{error}</div>;
  function navigate(next: View) {
    setView(next);
    if (next !== viewFromUrl()) history.pushState(null, '', viewUrl(next));
    window.scrollTo(0, 0); // A page opened from halfway down another one must still start at its heading.
  }
  // Menu items are real links (open in a new tab, copy address); a plain click switches the page in place.
  const tab = (id: View) => ({ href: viewUrl(id), 'aria-current': view === id ? 'page' as const : undefined,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault(); navigate(id);
    } });
  const disabled = busy || (working && !workerFailed);
  const refresh = () => action({ action: 'refresh' });
  const mark = (id: string, done: boolean) => action({ action: 'mark', id, done });
  return <><a href="#main" className="skip">Langsung ke konten</a><header className="top"><div className="wrap top-inner"><Brand/>
    {snapshot && <nav aria-label="Menu utama">
      <a {...tab('agenda')}><ListTodo aria-hidden="true"/>Agenda</a>
      <a {...tab('schedule')}><CalendarDays aria-hidden="true"/>Jadwal</a>
      <a {...tab('materials')}><BookMarked aria-hidden="true"/>Materi</a>
      <a {...tab('academics')}><GraduationCap aria-hidden="true"/>Akademik</a>
      <a {...tab('settings')}><Settings2 aria-hidden="true"/>Akun</a></nav>}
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
          <h1>Akun</h1>{warning}
          <SettingRow icon={School} title="SIAKAD" open={snapshot.account.connection !== 'connected'}
            on={snapshot.account.connection === 'connected'} warn={snapshot.account.connection !== 'connected'}
            status={snapshot.account.connection === 'connected' ? 'Terhubung' : snapshot.account.connection === 'reconnect' ? 'Perlu masuk ulang' : 'Belum terhubung'}>
          {snapshot.account.connection === 'connected' ? <><p>Agenda, presensi, KRS, dan nilai diperbarui otomatis. Kata sandi tersimpan terenkripsi.</p>
            <ConfirmAction label="Putuskan koneksi" question="Putuskan koneksi SIAKAD?" confirm="Ya, putuskan koneksi" busy={busy}
              detail="Kata sandi tersimpan akan dihapus dan pembaruan dihentikan. Data terakhir tetap bisa dibaca." run={() => action({ action: 'disconnect' })}/></> :
            <><p>{snapshot.account.connection === 'reconnect' ? 'SIAKAD meminta verifikasi ulang. Masukkan akun yang sama untuk melanjutkan.' : 'Hubungkan akun supaya agenda, presensi, KRS, dan nilai terisi.'}</p>
              <Credentials link busy={busy} action={action}/></>}</SettingRow>
          <AgentAccess request={request} message={message}/>
          <TelegramReminders request={request} message={message}/>
          <ThemeSetting/>
          <section className="setting-exit"><LogOut size={20} aria-hidden="true"/><ConfirmAction label="Keluar" question="Keluar dari perangkat ini?" confirm="Ya, keluar" busy={busy}
            detail="Untuk membuka agenda lagi, masuk dengan akun SIAKAD." run={() => action({ action: 'logout' })}/></section></section> :
        <>{warning}{view === 'materials' ? <CourseLibrary snapshot={snapshot} mark={mark} openSettings={() => navigate('settings')}/>
          : view === 'schedule' ? <SchedulePage snapshot={snapshot} openSettings={() => navigate('settings')}/>
          : view === 'academics'
          ? <Academics snapshot={snapshot} openSettings={() => navigate('settings')} refresh={refresh} disabled={disabled} busy={busy}
            retry={workerFailed} toggleCompensation={(term, title, done) => action({ action: 'compensation', term, title, done })}/>
          : <Agenda data={snapshot} mark={mark} openSettings={() => navigate('settings')} refresh={refresh} disabled={disabled} retry={workerFailed}
            scheduleLink={tab('schedule')}/>}</>}
    </main></>;
}
