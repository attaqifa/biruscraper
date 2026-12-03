import { reply } from '../src/m3/http.ts';
import { supabaseStore } from '../src/m3/supabase.ts';
import { linkCodeHash, webhookSecretMatches } from '../src/telegram.ts';

const help = 'Bot ini mengirim pengingat tenggat tugas dan kuis Biruscraper.\n\n'
  + 'Untuk menghubungkan, buka Biruscraper → Akun → Pengingat Telegram, lalu tekan "Hubungkan Telegram".\n'
  + 'Ketik /stop untuk menghentikan pengingat.';

// Telegram retries any non-2xx answer, so every update that passed the secret check is acknowledged with 200.
// The bot's reply rides on the webhook response itself; no outbound call and no bot token are needed here.
const answer = (chatId: number, text: string) => reply(200, { method: 'sendMessage', chat_id: chatId, text });

export function telegramApi(env: NodeJS.ProcessEnv, database: typeof fetch = fetch) {
  return async (request: Request): Promise<Response> => {
    if (env.BIRUS_TELEGRAM_ENABLED !== '1') return reply(404);
    if (request.method !== 'POST') return reply(405);
    if (!webhookSecretMatches(request.headers.get('X-Telegram-Bot-Api-Secret-Token'), env.TELEGRAM_WEBHOOK_SECRET)) return reply(401);

    const text = await request.text();
    if (text.length > 65_536) return reply(200);
    let update: { message?: { chat?: { id?: unknown; type?: unknown }; text?: unknown } };
    try { update = JSON.parse(text); } catch { return reply(200); }
    const chat = update?.message?.chat;
    const chatId = chat?.id;
    if (chat?.type !== 'private' || !Number.isSafeInteger(chatId) || typeof update.message?.text !== 'string') return reply(200);
    const id = chatId as number;

    const command = /^\/(start|stop|help)(?:@\w+)?(?:\s+(\S+))?\s*$/.exec(update.message.text.trim());
    try {
      const store = supabaseStore(env, database);
      if (command?.[1] === 'stop') {
        return answer(id, await store.rpc<boolean>('telegram_forget_chat', { p_chat_id: id })
          ? 'Pengingat dihentikan. Hubungkan lagi dari Biruscraper → Akun kapan saja.'
          : 'Chat ini belum terhubung ke akun Biruscraper.');
      }
      if (command?.[1] === 'start' && command[2]) {
        const hash = linkCodeHash(command[2]);
        const linked = hash !== null && await store.rpc<boolean>('telegram_link', { p_code_hash: hash, p_chat_id: id });
        return answer(id, linked
          ? 'Terhubung. Pengingat dikirim 24 jam dan 3 jam sebelum tenggat tugas atau kuis yang belum dikirim.\n\nKetik /stop untuk menghentikan.'
          : 'Tautan sudah kedaluwarsa atau sudah dipakai. Buat tautan baru dari Biruscraper → Akun → Pengingat Telegram.');
      }
      return answer(id, help);
    } catch {
      return answer(id, 'Biruscraper sedang tidak bisa dihubungi. Coba lagi beberapa menit lagi.');
    }
  };
}

export default { fetch: telegramApi(process.env) };
