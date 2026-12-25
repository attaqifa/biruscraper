'use client';

import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ConfirmAction } from './confirm-action';
import { stamp } from './model';

type Request = (path: string, input?: object) => Promise<any>;
type Key = { app: Client | 'lama'; createdAt: string; expiresAt: string; lastUsedAt: string | null };
type Status = { keys: Key[] };
type Setup = { title?: string; how: string; label: string; code: (url: string, token: string) => string };

const connector = (url: string, token: string) => `${url}/api/mcp?key=${token}`;
// Every app talks to the same remote /api/mcp address, so nothing has to be installed on the computer.
const clients: Record<'claude' | 'codex' | 'antigravity', { label: string; setups: Setup[] }> = {
  claude: { label: 'Claude', setups: [
    { title: 'claude.ai di web, HP, atau desktop', label: 'Alamat konektor', code: connector,
      how: 'Di Claude, buka Customize → Connectors → Add custom connector, tempel alamat ini, lalu pilih No sign in. Alamat ini memuat kunci akses, jadi jangan dibagikan: perlakukan seperti kata sandi.' },
    { title: 'Claude Code', label: 'Perintah terminal', how: 'Jalankan sekali di terminal komputer yang memakai Claude Code. Alamatnya sama dengan konektor di atas.',
      code: (url, token) => `claude mcp add --transport http --scope user biruscraper "${connector(url, token)}"` },
  ] },
  codex: { label: 'Codex', setups: [{ label: 'Perintah terminal', how: 'Jalankan sekali di terminal. Perintah ini memuat kunci akses, jadi jangan dibagikan.',
    code: (url, token) => `codex mcp add biruscraper --url "${connector(url, token)}"` }] },
  antigravity: { label: 'Antigravity', setups: [{ label: 'Konfigurasi JSON', how: 'Di Antigravity, buka Manage MCP Servers → View raw config, lalu gabungkan ke bagian mcpServers.',
    code: (url, token) => JSON.stringify({ mcpServers: { biruscraper: { serverUrl: `${url}/api/mcp`, headers: { Authorization: `Bearer ${token}` } } } }, null, 2) }] },
};
type Client = keyof typeof clients;

// Official app logos from LobeHub Icons (MIT), served from public/agents/.
const logos: Record<Client, string> = { claude: 'claude-code', codex: 'codex', antigravity: 'antigravity' };

/** Marks placeholders such as <token> so it is clear what still has to be filled in. */
const slots = (text: string) => text.split(/(<[a-z-]+>)/).map((part, i) => i % 2 ? <span key={i} className="slot">{part}</span> : part);

function Snippet({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const code = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => setCopied(true),
    // Clipboard is blocked (e.g. a non-HTTPS origin): select the text so it can be copied by hand.
    () => { if (code.current) getSelection()?.selectAllChildren(code.current); });
  return <div className="snippet">
    <div className="snippet-head"><span>{label}</span>
      <button type="button" onClick={copy} aria-label={copied ? 'Tersalin' : `Salin ${label.toLowerCase()}`}>
        {copied ? <Check aria-hidden="true"/> : <Copy aria-hidden="true"/>}{copied ? 'Tersalin' : 'Salin'}</button></div>
    <pre ref={code} className="agent-token">{slots(text)}</pre>
  </div>;
}

export function AgentAccess({ request, message }: { request: Request; message: (e: unknown) => string }) {
  const [status, setStatus] = useState<Status | null>(null);
  // Keys made during this visit: the only time each one can be shown.
  const [issued, setIssued] = useState<Partial<Record<Client, string>>>({});
  const [client, setClient] = useState<Client>('claude');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    // A database without the per-app key migration answers without `keys`; say so instead of crashing the page.
    request('/api/agent-token').then(value => { if (!active) return;
      if (Array.isArray(value?.keys)) setStatus(value); else setError('Layanan token belum tersedia.'); }, e => { if (active) setError(message(e)); });
    return () => { active = false; };
  }, [request, message]);

  const run = async (action: 'issue' | 'revoke', app: Key['app']) => {
    setBusy(true); setError('');
    try {
      const result = await request('/api/agent-token', { action, app });
      if (app !== 'lama') setIssued(current => ({ ...current, [app]: action === 'issue' ? result.token : undefined }));
      setStatus(current => {
        const keys = (current?.keys ?? []).filter(key => key.app !== app);
        return { keys: action === 'issue' ? [...keys, { app, createdAt: result.createdAt, expiresAt: result.expiresAt, lastUsedAt: null }] : keys };
      });
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };

  const keyFor = (app: Key['app']) => status?.keys.find(key => key.app === app);
  const { label, setups } = clients[client];
  const key = keyFor(client);
  const token = issued[client];
  const old = keyFor('lama');

  return <section className="agent-access"><h2>Akses asisten AI
    {/* Decorative: the intro below names the same apps, so the heading's accessible name stays short. */}
    <span className="agent-logos" aria-hidden="true">{(Object.keys(clients) as Client[]).map(id =>
      <span key={id} title={clients[id].label}><img src={`/agents/${logos[id]}.svg`} alt="" width={16} height={16}/></span>)}</span></h2>
    <p>Hubungkan Claude, Codex, atau Antigravity untuk membaca tugas, materi Moodle, dan jadwal kuliah. Setiap aplikasi punya kunci sendiri, jadi menambah satu tidak memutus yang lain.</p>
    {error && <div role="alert" className="warning">{error}</div>}
    {!status ? !error && <p role="status">Memeriksa kunci akses…</p> : <>
      <div className="tabs agent-clients" role="group" aria-label="Aplikasi asisten">
        {(Object.keys(clients) as Client[]).map(id => <button key={id} type="button" aria-pressed={client === id} onClick={() => setClient(id)}>
          <img src={`/agents/${logos[id]}.svg`} alt="" width={18} height={18}/>{clients[id].label}
          {keyFor(id) && <Check className="agent-on" aria-hidden="true"/>}</button>)}
      </div>
      {key ? <>
        <p>Kunci {label} aktif. {key.lastUsedAt ? `Terakhir dipakai ${stamp(key.lastUsedAt)}.` : 'Belum pernah dipakai.'} Berlaku sampai {stamp(key.expiresAt)} dan diperpanjang otomatis selama dipakai.</p>
        <button disabled={busy} onClick={() => run('issue', client)}>Ganti kunci {label}</button> <ConfirmAction key={client} className="danger" label={`Cabut kunci ${label}`} question={`Cabut kunci ${label}?`} confirm="Ya, cabut kunci" busy={busy}
          detail={`${label} langsung kehilangan akses. Aplikasi lain tetap terhubung.`} run={() => run('revoke', client)}/></> : <>
        <p>{label} belum punya kunci akses.</p>
        <button disabled={busy} onClick={() => run('issue', client)}>Buat kunci {label}</button></>}

      {token && <>
        <p className="agent-fresh" role="status"><strong>Salin sekarang.</strong> Kunci akses tidak akan ditampilkan lagi.</p>
        {setups.map(item => <div key={client + item.label} className="agent-step">
          {item.title && <strong>{item.title}</strong>}
          <p>{slots(item.how)}</p>
          <Snippet key={token} label={item.label} text={item.code(location.origin, token)}/>
        </div>)}
      </>}

      {old && <div className="agent-step">
        <p>Kunci lama (dibuat sebelum ada kunci per aplikasi) masih aktif sampai {stamp(old.expiresAt)}.</p>
        <ConfirmAction className="danger" label="Cabut kunci lama" question="Cabut kunci lama?" confirm="Ya, cabut kunci" busy={busy}
          detail="Asisten yang masih memakai kunci ini langsung kehilangan akses." run={() => run('revoke', 'lama')}/></div>}
    </>}
  </section>;
}
