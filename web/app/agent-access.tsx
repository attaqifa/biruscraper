'use client';

import { useEffect, useState } from 'react';
import { Bot } from 'lucide-react';
import { stamp } from './model';

type Request = (path: string, input?: object) => Promise<any>;
type Status = { token: { createdAt: string; expiresAt: string } | null };

export function AgentAccess({ request, message }: { request: Request; message: (e: unknown) => string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [issued, setIssued] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    request('/api/agent-token').then(value => { if (active) setStatus(value); }, e => { if (active) setError(message(e)); });
    return () => { active = false; };
  }, [request, message]);

  const run = async (action: 'issue' | 'revoke') => {
    setBusy(true); setError('');
    try {
      const result = await request('/api/agent-token', { action });
      if (action === 'issue') {
        setIssued(result.token);
        setStatus({ token: { createdAt: result.createdAt, expiresAt: result.expiresAt } });
      } else { setIssued(null); setStatus({ token: null }); }
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };

  const command = issued && `claude mcp add biruscraper --scope user -e BIRUS_URL=${location.origin} -e BIRUS_AGENT_TOKEN=${issued} -- node <path-repo>/mcp/server.ts`;
  return <section><Bot className="title-icon"/><h2>Akses Claude Code</h2>
    <p>Token baca saja untuk konektor MCP lokal: agenda, instruksi, dan lampiran tugas. Kata sandi dan cookie kampus tetap di server. Token berlaku 30 hari dan bisa dicabut kapan saja.</p>
    {error && <div role="alert" className="warning">{error}</div>}
    {issued && <div className="confirm"><strong>Salin token sekarang. Token tidak akan ditampilkan lagi.</strong>
      <pre className="agent-token">{command}</pre></div>}
    {!status ? <p role="status">Memeriksa token…</p> : status.token ? <>
      <p>Token aktif sejak {stamp(status.token.createdAt)}, berlaku sampai {stamp(status.token.expiresAt)}.</p>
      <button disabled={busy} onClick={() => run('issue')}>Ganti token</button> <button className="danger" disabled={busy} onClick={() => run('revoke')}>Cabut token</button></> :
      <button disabled={busy} onClick={() => run('issue')}>Buat token</button>}
  </section>;
}
