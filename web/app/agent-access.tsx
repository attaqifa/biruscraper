'use client';

import { useEffect, useState } from 'react';
import { stamp } from './model';

type Request = (path: string, input?: object) => Promise<any>;
type Status = { token: { createdAt: string; expiresAt: string } | null };

// Every Claude app shares one remote /api/mcp address; Codex and Antigravity still run the local stdio server.
const clients = {
  claude: { label: 'Claude', hint: 'Satu alamat untuk semua aplikasi Claude. Di claude.ai (web, HP, desktop) buka Customize → Connectors → Add custom connector, tempel alamat ini, pilih No sign in. Untuk Claude Code, jalankan perintah kedua di terminal.' },
  codex: { label: 'Codex', hint: 'Jalankan perintah ini di terminal.' },
  antigravity: { label: 'Antigravity', hint: 'Buka Manage MCP Servers → View raw config, lalu gabungkan ke bagian mcpServers.' },
};
type Client = keyof typeof clients;

// Official app logos from LobeHub Icons (MIT), served from public/agents/.
const logos: Record<Client, string> = { claude: 'claudecode', codex: 'codex', antigravity: 'antigravity' };
const connector = (url: string, token: string) => `${url}/api/mcp?key=${token}`;
function setup(client: Client, url: string, token: string) {
  if (client === 'claude') return connector(url, token);
  const server = '<path-repo>/mcp/server.ts';
  if (client === 'codex') return `codex mcp add biruscraper --env BIRUS_URL=${url} --env BIRUS_AGENT_TOKEN=${token} -- node ${server}`;
  return JSON.stringify({ mcpServers: { biruscraper: { command: 'node', args: [server], env: { BIRUS_URL: url, BIRUS_AGENT_TOKEN: token } } } }, null, 2);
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

  return <section><h2>Akses asisten AI</h2>
    <p>Izinkan asisten AI, seperti Claude di web dan HP, Claude Code, Codex, atau Antigravity, membaca agenda, instruksi, dan lampiran tugas. Aksesnya hanya baca; kata sandi dan cookie kampus tetap di server. Token berlaku 30 hari dan bisa dicabut kapan saja.</p>
    {error && <div role="alert" className="warning">{error}</div>}
    {issued && <div className="confirm"><strong>Salin token sekarang. Token tidak akan ditampilkan lagi.</strong>
      <div className="tabs agent-clients" role="group" aria-label="Pilih aplikasi">
        {(Object.keys(clients) as Client[]).map(id => <button key={id} type="button" aria-pressed={client === id} onClick={() => setClient(id)}><img src={`/agents/${logos[id]}.svg`} alt="" width={18} height={18}/>{clients[id].label}</button>)}
      </div>
      <p>{clients[client].hint}{client === 'claude' && ' Alamat ini berisi token: perlakukan seperti kata sandi.'}</p>
      <pre className="agent-token">{setup(client, location.origin, issued)}</pre>
      {client === 'claude' && <pre className="agent-token">{`claude mcp add --transport http --scope user biruscraper "${connector(location.origin, issued)}"`}</pre>}</div>}
    {!status ? <p role="status">Memeriksa token…</p> : status.token ? <>
      <p>Token aktif sejak {stamp(status.token.createdAt)}, berlaku sampai {stamp(status.token.expiresAt)}.</p>
      <button disabled={busy} onClick={() => run('issue')}>Ganti token</button> <button className="danger" disabled={busy} onClick={() => run('revoke')}>Cabut token</button></> :
      <button disabled={busy} onClick={() => run('issue')}>Buat token</button>}
  </section>;
}
