'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Send } from 'lucide-react';
import { ConfirmAction } from './confirm-action';
import { stamp } from './model';
import { SettingRow } from './setting-row';

type Request = (path: string, input?: object) => Promise<any>;
type Status = { linkedAt: string | null; bot: string | null };
type Link = { url: string; expiresAt: string };

// Linking happens in the Telegram app, so the status is re-read whenever the student returns to this tab.
export function TelegramReminders({ request, message }: { request: Request; message: (e: unknown) => string }) {
  const [status, setStatus] = useState<Status | 'off' | null>(null);
  const [link, setLink] = useState<Link | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const alive = useRef(true);

  const check = useCallback(async (asked = false) => {
    try {
      const value: Status = await request('/api/telegram-link');
      if (!alive.current) return;
      setStatus(value); setError('');
      if (value.linkedAt) { setLink(null); setNotice(''); }
      else if (asked) setNotice('Belum terhubung. Tekan Start di chat bot, lalu periksa lagi.');
    } catch (e) {
      if (!alive.current) return;
      if ((e as { status?: number }).status === 404) setStatus('off');
      else setError(message(e));
    }
  }, [request, message]);

  useEffect(() => {
    alive.current = true;
    void check();
    const recheck = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', recheck);
    return () => { alive.current = false; document.removeEventListener('visibilitychange', recheck); };
  }, [check]);

  const run = async (action: 'start' | 'unlink') => {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await request('/api/telegram-link', { action });
      if (action === 'start') setLink(result);
      else { setLink(null); setStatus(current => current && current !== 'off' ? { ...current, linkedAt: null } : current); }
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };

  if (status === 'off') return null;
  const bot = status?.bot ? '@' + status.bot : 'bot Biruscraper';
  return <SettingRow icon={Send} title="Pengingat Telegram" on={!!status?.linkedAt} warn={!status && !!error}
    status={!status ? error ? 'Status belum bisa diperiksa' : 'Memeriksa…' : status.linkedAt ? 'Terhubung' : 'Belum terhubung'}>
    <p>Dapat pesan 24 jam dan 3 jam sebelum tenggat tugas atau kuis yang belum kamu kirim. Biruscraper hanya menyimpan ID chat Telegram-mu.</p>
    {error && <div role="alert" className="warning">{error}</div>}
    {!status ? <p role="status">Memeriksa status…</p> : status.linkedAt ? <>
      <p>Terhubung ke {bot} sejak {stamp(status.linkedAt)}. Ketik /stop di chat bot untuk berhenti dari Telegram.</p>
      <ConfirmAction className="danger" label="Putuskan Telegram" question="Putuskan Telegram?" confirm="Ya, putuskan Telegram" busy={busy}
        detail="Pengingat tenggat tidak lagi dikirim ke Telegram. Kamu bisa menghubungkannya lagi kapan saja." run={() => run('unlink')}/></> :
      link ? <div className="confirm"><strong>Buka {bot}, lalu tekan Start.</strong>
        <p>Tautan berlaku sampai {stamp(link.expiresAt)} dan hanya bisa dipakai sekali. Jangan bagikan tautan ini.</p>
        <a className="primary" href={link.url} target="_blank" rel="noopener noreferrer">Buka Telegram<ExternalLink size={17} aria-hidden="true"/></a>{' '}
        <button disabled={busy} onClick={() => check(true)}>Periksa status</button> <button disabled={busy} onClick={() => { setLink(null); setNotice(''); }}>Batal</button>
        {notice && <p role="status">{notice}</p>}</div> :
      <button disabled={busy} onClick={() => run('start')}>Hubungkan Telegram</button>}
  </SettingRow>;
}
