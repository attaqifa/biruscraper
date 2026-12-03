import { reply } from '../src/m3/http.ts';
import { sessionHash } from '../src/m3/session.ts';
import { supabaseStore } from '../src/m3/supabase.ts';
import { botUsername, createLinkCode } from '../src/telegram.ts';

export function telegramLinkApi(env: NodeJS.ProcessEnv, database: typeof fetch = fetch) {
  return async (request: Request): Promise<Response> => {
    if (env.BIRUS_CAMPUS_LOGIN_ENABLED !== '1' || env.BIRUS_TELEGRAM_ENABLED !== '1') return reply(404);
    if (request.method !== 'GET' && request.method !== 'POST') return reply(405);
    const hash = sessionHash(request);
    if (!hash) return reply(401);
    const bot = botUsername(env);

    try {
      const store = supabaseStore(env, database);
      if (request.method === 'GET') {
        const status = await store.rpc<{ linkedAt: string | null } | null>('telegram_status', { p_session_hash: hash });
        return status ? reply(200, { ...status, bot }) : reply(401);
      }

      if (request.headers.get('Origin') !== new URL(request.url).origin) return reply(403);
      if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return reply(415);
      const text = await request.text();
      if (text.length > 256) return reply(413);
      let input: unknown;
      try { input = JSON.parse(text); } catch { return reply(400); }
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1) return reply(400);
      const action = (input as { action?: unknown }).action;

      if (action === 'unlink') {
        return await store.rpc<boolean>('telegram_unlink', { p_session_hash: hash }) ? reply(204) : reply(401);
      }
      if (action !== 'start') return reply(400);
      if (!bot) return reply(503, { error: 'Bot Telegram belum dikonfigurasi.' });
      const link = createLinkCode();
      const result = await store.rpc<{ expiresAt: string } | null>('telegram_link_code', { p_session_hash: hash, p_code_hash: link.hash });
      return result ? reply(201, { url: `https://t.me/${bot}?start=${link.code}`, ...result }) : reply(401);
    } catch {
      return reply(503, { error: 'Layanan Telegram belum tersedia.' });
    }
  };
}

export default { fetch: telegramLinkApi(process.env) };
