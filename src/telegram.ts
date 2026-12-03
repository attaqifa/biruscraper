import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { MOODLE } from './campus.ts';
import { supabaseStore } from './m3/supabase.ts';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');

// The /start payload of the bot link: 32 random bytes fit Telegram's 64-character deep-link limit. Only its hash is stored.
export function createLinkCode() {
  const code = randomBytes(32).toString('base64url');
  return { code, hash: digest(code) };
}
export const linkCodeHash = (code: string) => /^[A-Za-z0-9_-]{43}$/.test(code) ? digest(code) : null;

export const botUsername = (env: NodeJS.ProcessEnv) => {
  const name = env.TELEGRAM_BOT_USERNAME?.replace(/^@/, '') ?? '';
  return /^[A-Za-z][A-Za-z0-9_]{1,28}bot$/i.test(name) ? name : null;
};
const botToken = (env: NodeJS.ProcessEnv) => {
  const token = env.TELEGRAM_BOT_TOKEN ?? '';
  return /^\d{5,16}:[A-Za-z0-9_-]{30,64}$/.test(token) ? token : null;
};

// Telegram echoes the secret given to setWebhook in this header on every update.
export function webhookSecretMatches(header: string | null, secret: string | undefined) {
  if (!header || !secret || !/^[A-Za-z0-9_-]{32,256}$/.test(secret)) return false;
  return timingSafeEqual(Buffer.from(digest(header)), Buffer.from(digest(secret)));
}

export type Reminder = { userId: string; chatId: number; item: string; title: string; course: string; dueAt: string;
  reminder: '24h' | '3h'; state: 'not_submitted' | 'draft' | 'in_progress'; checkedAt: string };

const clock = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'short', day: 'numeric', month: 'short',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const stamp = (iso: string) => clock.format(new Date(iso)) + ' WIB';
export const states = { not_submitted: 'Belum dikirim', draft: 'Masih draf', in_progress: 'Sedang dikerjakan' };
export const itemLink = (item: string) => { const [kind, id] = item.split(':'); return `${MOODLE}/mod/${kind}/view.php?id=${id}`; };
export const clip = (text: string, length: number) => text.length > length ? text.slice(0, length - 1) + '…' : text;

export function left(ms: number) {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return Math.floor(hours / 24) + ' hari' + (hours % 24 ? ' ' + hours % 24 + ' jam' : '') + ' lagi';
  return (hours ? hours + ' jam' + (minutes % 60 ? ' ' : '') : '') + (minutes % 60 ? minutes % 60 + ' menit' : '') + ' lagi';
}

// Plain text on purpose: titles come from Moodle and must not be read as Telegram markup.
export function reminderText(items: Reminder[], now: number) {
  const lines = [items.length === 1 ? 'Tenggat ' + left(Date.parse(items[0].dueAt) - now) : items.length + ' tenggat dalam 24 jam'];
  for (const item of items) {
    const kind = item.item.split(':')[0];
    lines.push('', clip(item.title, 200), (kind === 'quiz' ? 'Kuis' : 'Tugas') + ' · ' + clip(item.course, 120),
      (kind === 'quiz' ? 'Ditutup ' : 'Tenggat ') + stamp(item.dueAt) + (items.length > 1 ? ' · ' + left(Date.parse(item.dueAt) - now) : ''),
      states[item.state], itemLink(item.item));
  }
  const oldest = items.map(item => item.checkedAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  lines.push('', `Status per ${stamp(oldest)}. Ketik /stop untuk menghentikan pengingat.`);
  return lines.join('\n');
}

type Delivery = 'sent' | 'retry' | 'limited' | 'gone' | 'failed';

export async function sendTelegram(token: string, chatId: number, text: string, transport: typeof fetch = fetch): Promise<Delivery> {
  try {
    const response = await transport(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(5_000),
      body: JSON.stringify({ chat_id: chatId, text, link_preview_options: { is_disabled: true } }),
    });
    await response.body?.cancel();
    if (response.ok) return 'sent';
    if (response.status === 429) return 'limited';
    if (response.status === 403) return 'gone';
    return response.status >= 500 ? 'retry' : 'failed';
  } catch {
    return 'retry';
  }
}

export type ReminderRun = { enabled: boolean; sent: number; retry: number; gone: number; failed: number };

// One message per chat (at most eight items) keeps a busy evening inside Telegram's per-chat rate limit.
export async function sendTelegramReminders(env: NodeJS.ProcessEnv, database: typeof fetch = fetch,
  telegram: typeof fetch = fetch, now = Date.now): Promise<ReminderRun> {
  const run = { enabled: false, sent: 0, retry: 0, gone: 0, failed: 0 };
  if (env.BIRUS_TELEGRAM_ENABLED !== '1') return run;
  const token = botToken(env);
  if (!token) throw new Error('Telegram configuration missing');

  const store = supabaseStore(env, database);
  const stopAt = now() + 12_000;
  const claimed = await store.rpc<Reminder[]>('telegram_claim_reminders', { p_limit: 40 });
  const messages: Reminder[][] = [];
  for (const reminder of claimed) {
    const last = messages.findLast(group => group[0].chatId === reminder.chatId);
    if (last && last.length < 8) last.push(reminder);
    else messages.push([reminder]);
  }

  let paused = false;
  for (const items of messages) {
    const result = paused || now() > stopAt ? 'retry' : await sendTelegram(token, items[0].chatId, reminderText(items, now()), telegram);
    if (result === 'limited') paused = true;
    if (result === 'gone') await store.rpc('telegram_forget_chat', { p_chat_id: items[0].chatId });
    if (result === 'retry' || result === 'limited') {
      for (const item of items) await store.rpc('telegram_release_reminder',
        { p_user: item.userId, p_item: item.item, p_due_at: item.dueAt, p_reminder: item.reminder });
    }
    run[result === 'limited' ? 'retry' : result] += items.length;
  }
  return { ...run, enabled: true };
}
