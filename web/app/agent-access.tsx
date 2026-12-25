'use client';

import { Bot, Check, ChevronDown, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ConfirmAction } from './confirm-action';
import { stamp } from './model';
import { SettingRow } from './setting-row';

type Request = (path: string, input?: object) => Promise<any>;
type Key = { app: Client | 'lama'; createdAt: string; expiresAt: string; lastUsedAt: string | null };
type Status = { keys: Key[] };
type Setup = { title?: string; how: string; label: string; code: (url: string, token: string) => string };

const connector = (url: string, token: string) => `${url}/api/mcp?key=${token}`;
// Every app talks to the same remote /api/mcp address, so nothing has to be installed on the computer.
const clients: Record<'claude' | 'codex' | 'antigravity', { label: string; setups: Setup[] }> = {
  claude: { label: 'Claude', setups: [
    { label: 'Alamat konektor', code: connector,
      how: 'Di Claude (web, HP, atau desktop), buka Customize → Connectors → Add custom connector. Tempel alamat ini, lalu pilih No sign in.' },
    { title: 'Pakai Claude Code?', label: 'Perintah terminal', how: 'Jalankan sekali di terminal komputer yang memakai Claude Code.',
      code: (url, token) => `claude mcp add --transport http --scope user biruscraper "${connector(url, token)}"` },
  ] },
  codex: { label: 'Codex', setups: [{ label: 'Perintah terminal', how: 'Jalankan sekali di terminal.',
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

function Setup({ setup, token }: { setup: Setup; token: string }) {
  return <div className="agent-step"><Snippet key={token} label={setup.label} text={setup.code(location.origin, token)}/><p>{setup.how}</p></div>;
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

  const apps = Object.keys(clients) as Client[];
  const linked = apps.filter(keyFor).map(id => clients[id].label);

  return <SettingRow icon={Bot} title="Asisten AI" className="agent-access" on={linked.length > 0} warn={!status && !!error}
    status={!status ? error ? 'Status belum bisa diperiksa' : 'Memeriksa…'
      : linked.length ? 'Kunci aktif: ' + linked.join(', ') : old ? 'Kunci lama masih aktif' : 'Belum terhubung'}>
    <p>Asisten bisa membaca tugas, materi Moodle, dan jadwal kuliahmu.</p>
    {error && <div role="alert" className="warning">{error}</div>}
    {status && <>
      <h3 id="agent-apps">1. Pilih aplikasi</h3>
      <div className="agent-clients" role="group" aria-labelledby="agent-apps">
        {apps.map(id => <button key={id} type="button" aria-pressed={client === id} onClick={() => setClient(id)}>
          <img src={`/agents/${logos[id]}.svg`} alt="" width={18} height={18}/>{clients[id].label}
          {keyFor(id) && <Check className="agent-on" aria-hidden="true"/>}</button>)}
      </div>
      {!key && <><h3>2. Buat kunci</h3>
        <button className="primary" disabled={busy} onClick={() => run('issue', client)}>Buat kunci {label}</button></>}

      {token && <>
        <h3>2. Salin dan pasang</h3>
        <p className="agent-fresh" role="status"><strong>Salin sekarang.</strong> Kunci akses tidak akan ditampilkan lagi. Jaga seperti kata sandi.</p>
        <Setup setup={setups[0]} token={token}/>
        {setups.slice(1).map(item => <details key={item.label} className="fold"><summary><h3>{item.title}</h3><ChevronDown size={16} aria-hidden="true"/></summary>
          <Setup setup={item} token={token}/></details>)}
        <h3>3. Selesai</h3>
        <p>Buka {label}, lalu tanyakan “Apa tugasku minggu ini?”</p>
      </>}

      {key && <>
        {!token && <p className="agent-state">Kunci {label} aktif. {key.lastUsedAt ? `Terakhir dipakai ${stamp(key.lastUsedAt)}.` : 'Belum pernah dipakai.'}</p>}
        <details key={client} className="fold agent-manage"><summary><h3>Kelola kunci {label}</h3><ChevronDown size={16} aria-hidden="true"/></summary>
          <p>Berlaku sampai {stamp(key.expiresAt)} dan diperpanjang otomatis selama dipakai. Ganti kunci kalau hilang atau bocor.</p>
          <div className="agent-actions">
            <ConfirmAction key={key.createdAt + (token ?? '')} label={`Ganti kunci ${label}`} question={`Ganti kunci ${label}?`} confirm="Ya, ganti kunci" busy={busy}
              detail={`Kunci sekarang langsung berhenti berlaku. Kunci baru perlu dipasang lagi di ${label}.`} run={() => run('issue', client)}/>
            <ConfirmAction className="danger" label={`Cabut kunci ${label}`} question={`Cabut kunci ${label}?`} confirm="Ya, cabut kunci" busy={busy}
              detail={`${label} langsung kehilangan akses. Aplikasi lain tetap terhubung.`} run={() => run('revoke', client)}/>
          </div></details></>}

      {old && <div className="agent-step">
        <p>Kunci lama (dibuat sebelum ada kunci per aplikasi) masih aktif sampai {stamp(old.expiresAt)}.</p>
        <ConfirmAction className="danger" label="Cabut kunci lama" question="Cabut kunci lama?" confirm="Ya, cabut kunci" busy={busy}
          detail="Asisten yang masih memakai kunci ini langsung kehilangan akses." run={() => run('revoke', 'lama')}/></div>}
    </>}
  </SettingRow>;
}
