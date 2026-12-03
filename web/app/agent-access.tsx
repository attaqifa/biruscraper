'use client';

import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { stamp } from './model';

type Request = (path: string, input?: object) => Promise<any>;
type Status = { token: { createdAt: string; expiresAt: string } | null };
type Setup = { title?: string; how: string; label: string; code: (url: string, token: string) => string };

const server = '<path-repo>/mcp/server.ts';
const connector = (url: string, token: string) => `${url}/api/mcp?key=${token}`;

// Every Claude app shares one remote /api/mcp address; Codex and Antigravity still run the local stdio server.
const clients: Record<'claude' | 'codex' | 'antigravity', { label: string; setups: Setup[] }> = {
  claude: { label: 'Claude', setups: [
    { title: 'claude.ai di web, HP, atau desktop', label: 'Alamat konektor', code: connector,
      how: 'Buka Customize → Connectors → Add custom connector, tempel alamat ini, lalu pilih No sign in. Alamat ini berisi token: perlakukan seperti kata sandi.' },
    { title: 'Claude Code', label: 'Terminal', how: 'Jalankan di terminal. Alamatnya sama dengan konektor di atas.',
      code: (url, token) => `claude mcp add --transport http --scope user biruscraper "${connector(url, token)}"` },
  ] },
  codex: { label: 'Codex', setups: [{ label: 'Terminal', how: 'Jalankan perintah ini di terminal.',
    code: (url, token) => `codex mcp add biruscraper --env BIRUS_URL=${url} --env BIRUS_AGENT_TOKEN=${token} -- node ${server}` }] },
  antigravity: { label: 'Antigravity', setups: [{ label: 'Konfigurasi JSON', how: 'Buka Manage MCP Servers → View raw config, lalu gabungkan ke bagian mcpServers.',
    code: (url, token) => JSON.stringify({ mcpServers: { biruscraper: { command: 'node', args: [server], env: { BIRUS_URL: url, BIRUS_AGENT_TOKEN: token } } } }, null, 2) }] },
};
type Client = keyof typeof clients;

// Official app logos from LobeHub Icons (MIT), served from public/agents/.
const logos: Record<Client, string> = { claude: 'claude', codex: 'codex', antigravity: 'antigravity' };

/** Marks placeholders such as <token> and <path-repo> so it is clear what still has to be filled in. */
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
  const [issued, setIssued] = useState<string | null>(null);
  const [client, setClient] = useState<Client>('claude');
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

  return <section className="agent-access"><h2>Akses asisten AI
    {/* Decorative: the intro below names the same apps, so the heading's accessible name stays short. */}
    <span className="agent-logos" aria-hidden="true">{(Object.keys(clients) as Client[]).map(id =>
      <span key={id} title={clients[id].label}><img src={`/agents/${logos[id]}.svg`} alt="" width={16} height={16}/></span>)}</span></h2>
    <p>Izinkan asisten AI, seperti Claude (web, HP, desktop, dan Claude Code), Codex, atau Antigravity, membaca agenda, instruksi, dan lampiran tugas. Aksesnya hanya baca; kata sandi dan cookie kampus tetap di server. Token berlaku 30 hari dan bisa dicabut kapan saja.</p>
    {error && <div role="alert" className="warning">{error}</div>}
    {!status ? <p role="status">Memeriksa token…</p> : status.token ? <>
      <p>Token aktif sejak {stamp(status.token.createdAt)}, berlaku sampai {stamp(status.token.expiresAt)}.</p>
      <button disabled={busy} onClick={() => run('issue')}>Ganti token</button> <button className="danger" disabled={busy} onClick={() => run('revoke')}>Cabut token</button></> :
      <button disabled={busy} onClick={() => run('issue')}>Buat token</button>}

    <h3 id="agent-apps">Pasang di aplikasi</h3>
    <div className="tabs agent-clients" role="group" aria-labelledby="agent-apps">
      {(Object.keys(clients) as Client[]).map(id => <button key={id} type="button" aria-pressed={client === id} onClick={() => setClient(id)}>
        <img src={`/agents/${logos[id]}.svg`} alt="" width={18} height={18}/>{clients[id].label}</button>)}
    </div>
    {/* The token is shown only once; otherwise every snippet keeps a <token> placeholder. */}
    {issued ? <p className="agent-fresh" role="status"><strong>Salin sekarang.</strong> Token tidak akan ditampilkan lagi.</p>
      : status && <p className="agent-note">{status.token
        ? <>Token hanya ditampilkan sekali. Ganti <span className="slot">{'<token>'}</span> dengan token yang sudah kamu simpan, atau tekan Ganti token untuk mendapat yang baru.</>
        : <>Tekan Buat token, lalu <span className="slot">{'<token>'}</span> di bawah terisi otomatis.</>}</p>}
    {clients[client].setups.map(item => <div key={client + item.label} className="agent-step">
      {item.title && <strong>{item.title}</strong>}
      <p>{item.how}</p>
      <Snippet key={issued ?? ''} label={item.label} text={item.code(location.origin, issued ?? '<token>')}/>
    </div>)}
  </section>;
}
