export const isUuid = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);

export function supabaseStore(env: NodeJS.ProcessEnv, transport: typeof fetch = fetch) {
  const origin = new URL(env.SUPABASE_URL ?? '');
  const secret = env.SUPABASE_SECRET_KEY;
  if ((origin.protocol !== 'https:' && !(origin.protocol === 'http:' && origin.hostname === '127.0.0.1'))
    || origin.href !== origin.origin + '/' || !secret?.startsWith('sb_secret_')) {
    throw new Error('Supabase configuration missing');
  }

  return {
    async rpc<T>(name: string, args: object = {}): Promise<T> {
      const response = await transport(new URL(`/rest/v1/rpc/birus_${name}`, origin), {
        method: 'POST', headers: { apikey: secret, 'Content-Type': 'application/json' }, body: JSON.stringify(args),
        redirect: 'error', signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error('Supabase request failed');
      }
      if (response.status === 204) return undefined as T;
      return response.json() as Promise<T>;
    },
  };
}
