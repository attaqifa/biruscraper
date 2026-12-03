'use client';

import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ConfirmAction } from './confirm-action';
import { stamp } from './model';

type Request = (path: string, input?: object) => Promise<any>;
type Status = { token: { createdAt: string; expiresAt: string } | null };
type Setup = { title?: string; how: string; label: string; code: (url: string, token: string) => string };

const server = '<path-repo>/mcp/server.ts';
const connector = (url: string, token: string) => `${url}/api/mcp?key=${token}`;
const local = 'Codex dan Antigravity menjalankan penghubung kecil di komputer sendiri, jadi perlu salinan kode biruscraper. Ganti <path-repo> dengan folder salinan itu.';

// Every Claude app shares one remote /api/mcp address; Codex and Antigravity still run the local stdio server.
const clients: Record<'claude' | 'codex' | 'antigravity', { label: string; setups: Setup[] }> = {
  claude: { label: 'Claude', setups: [
    { title: 'claude.ai di web, HP, atau desktop', label: 'Alamat konektor', code: connector,
      how: 'Di Claude, buka Customize → Connectors → Add custom connector, tempel alamat ini, lalu pilih No sign in. Alamat ini memuat kunci akses, jadi jangan dibagikan: perlakukan seperti kata sandi.' },
    { title: 'Claude Code', label: 'Perintah terminal', how: 'Jalankan sekali di terminal komputer yang memakai Claude Code. Alamatnya sama dengan konektor di atas.',
      code: (url, token) => `claude mcp add --transport http --scope user biruscraper "${connector(url, token)}"` },
  ] },
  codex: { label: 'Codex', setups: [{ label: 'Perintah terminal', how: local + ' Jalankan perintah ini sekali di terminal.',
    code: (url, token) => `codex mcp add biruscraper --env BIRUS_URL=${url} --env BIRUS_AGENT_TOKEN=${token} -- node ${server}` }] },
  antigravity: { label: 'Antigravity', setups: [{ label: 'Konfigurasi JSON', how: local + ' Di Antigravity, buka Manage MCP Servers → View raw config, lalu gabungkan ke bagian mcpServers.',
    code: (url, token) => JSON.stringify({ mcpServers: { biruscraper: { command: 'node', args: [server], env: { BIRUS_URL: url, BIRUS_AGENT_TOKEN: token } } } }, null, 2) }] },
};
type Client = keyof typeof clients;

// Official app logos from LobeHub Icons (MIT), served from public/agents/.
const logos: Record<Client, string> = { claude: 'claude-code', codex: 'codex', antigravity: 'antigravity' };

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
    <p>Hubungkan asisten AI seperti Claude, Codex, atau Antigravity agar bisa menjawab pertanyaan tentang agenda, instruksi, lampiran tugas, dan materi Moodle. Kunci lama tetap terbatas hingga kamu membuat kunci baru. Asisten hanya bisa membaca: tidak bisa mengirim tugas atau mengubah data. Kata sandi dan sesi login kampus tetap di server dan tidak dibagikan. Asisten masuk dengan kunci akses yang berlaku 30 hari dan bisa dicabut kapan saja.</p>
    {error && <div role="alert" className="warning">{error}</div>}
    {!status ? <p role="status">Memeriksa kunci akses…</p> : status.token ? <>
      <p>Kunci akses aktif sejak {stamp(status.token.createdAt)}, berlaku sampai {stamp(status.token.expiresAt)}. Membuat kunci baru langsung menonaktifkan kunci lama.</p>
      <button disabled={busy} onClick={() => run('issue')}>Ganti kunci akses</button> <ConfirmAction className="danger" label="Cabut kunci akses" question="Cabut kunci akses?" confirm="Ya, cabut kunci" busy={busy}
        detail="Asisten AI yang memakai kunci ini langsung kehilangan akses. Buat kunci baru untuk menghubungkannya lagi." run={() => run('revoke')}/></> :
      <button disabled={busy} onClick={() => run('issue')}>Buat kunci akses</button>}

    {/* The setup appears only right after a key is made: the one time the key itself can be shown. */}
    {issued && <>
      <h3 id="agent-apps">Pasang di aplikasi</h3>
      <div className="tabs agent-clients" role="group" aria-labelledby="agent-apps">
        {(Object.keys(clients) as Client[]).map(id => <button key={id} type="button" aria-pressed={client === id} onClick={() => setClient(id)}>
          <img src={`/agents/${logos[id]}.svg`} alt="" width={18} height={18}/>{clients[id].label}</button>)}
      </div>
      <p className="agent-fresh" role="status"><strong>Salin sekarang.</strong> Kunci akses tidak akan ditampilkan lagi.</p>
      {clients[client].setups.map(item => <div key={client + item.label} className="agent-step">
        {item.title && <strong>{item.title}</strong>}
        <p>{slots(item.how)}</p>
        <Snippet key={issued} label={item.label} text={item.code(location.origin, issued)}/>
      </div>)}
    </>}
  </section>;
}
