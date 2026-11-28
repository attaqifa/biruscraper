export const isUuid = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);

export function supabaseStore(env: NodeJS.ProcessEnv, transport: typeof fetch = fetch) {
  const origin = new URL(env.SUPABASE_URL ?? '');
  const publishable = env.SUPABASE_PUBLISHABLE_KEY;
  const secret = env.SUPABASE_SECRET_KEY;
  if ((origin.protocol !== 'https:' && !(origin.protocol === 'http:' && origin.hostname === '127.0.0.1'))
    || origin.href !== origin.origin + '/' || !publishable?.startsWith('sb_publishable_') || !secret?.startsWith('sb_secret_')) {
    throw new Error('Supabase configuration missing');
  }

  async function read(path: string, apiKey: string, token?: string, body?: object) {
    const headers = new Headers({ apikey: apiKey });
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (body) headers.set('Content-Type', 'application/json');
    return transport(new URL(path, origin), { method: body ? 'POST' : 'GET', headers,
      body: body ? JSON.stringify(body) : undefined, redirect: 'error', signal: AbortSignal.timeout(8_000) });
  }

  async function json<T>(response: Response): Promise<T> {
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('Supabase request failed');
    }
    return response.json() as Promise<T>;
  }

  return {
    async member(token: string) {
      const check = await read('/auth/v1/user', publishable, token);
      if ([400, 401, 403].includes(check.status)) {
        await check.body?.cancel();
        return null;
      }
      const user = await json<{ id?: unknown; role?: unknown; email_confirmed_at?: unknown; is_anonymous?: unknown }>(check);
      if (!isUuid(user.id) || user.role !== 'authenticated' || user.is_anonymous === true || !user.email_confirmed_at) return null;
      const records = await json<{ version: string }[]>(await read(`/rest/v1/birus_accounts?select=version&user_id=eq.${user.id}`, publishable, token));
      return { id: user.id, version: records.length === 1 && isUuid(records[0].version) ? records[0].version : null };
    },
    async snapshot(token: string) {
      return json<object | null>(await read('/rest/v1/rpc/birus_snapshot', publishable, token, {}));
    },
    async rpc<T>(name: string, arguments_: object = {}): Promise<T> {
      return json<T>(await read(`/rest/v1/rpc/birus_${name}`, secret, undefined, arguments_));
    },
  };
}
