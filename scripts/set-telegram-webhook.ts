// Points the Telegram bot at this deployment and sets its command menu. Run once per production domain:
//   node --env-file=.env.local scripts/set-telegram-webhook.ts https://<domain>
// Never prints the bot token; Telegram's own description is shown for each step.
const token = process.env.TELEGRAM_BOT_TOKEN ?? '';
const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? '';
const site = process.argv[2] ? new URL(process.argv[2]) : null;

if (!/^\d{5,16}:[A-Za-z0-9_-]{30,64}$/.test(token)) throw new Error('TELEGRAM_BOT_TOKEN is missing or malformed');
if (!/^[A-Za-z0-9_-]{32,256}$/.test(secret)) throw new Error('TELEGRAM_WEBHOOK_SECRET must be 32-256 characters of A-Z, a-z, 0-9, _ or -');
if (!site || site.protocol !== 'https:') throw new Error('Pass the https origin of the deployment, e.g. https://biruscraper.example');

async function call(method: string, body: object) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
  });
  const result = await response.json().catch(() => ({})) as { ok?: boolean; description?: string };
  console.log(`${method}: ${result.ok ? 'ok' : 'failed'}${result.description ? ' (' + result.description + ')' : ''}`);
  if (!result.ok) process.exitCode = 1;
}

await call('setWebhook', { url: new URL('/api/telegram', site.origin).href, secret_token: secret,
  allowed_updates: ['message'], drop_pending_updates: true });
await call('setMyCommands', { commands: [
  { command: 'tugas', description: 'Tenggat 7 hari ke depan' },
  { command: 'hariini', description: 'Kuliah dan tenggat hari ini' },
  { command: 'besok', description: 'Kuliah dan tenggat besok' },
  { command: 'status', description: 'Kondisi akun dan data' },
  { command: 'start', description: 'Cara menghubungkan akun Biruscraper' },
  { command: 'stop', description: 'Hentikan pengingat tenggat' },
] });
