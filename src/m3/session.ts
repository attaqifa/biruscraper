import { createHash, randomBytes } from 'node:crypto';

const name = '__Host-birus_session';
const lifetimeSeconds = 7 * 24 * 60 * 60;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

function cookie(value: string, maxAge: number) {
  return `${name}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

export function createWebSession() {
  const token = randomBytes(32).toString('base64url');
  return { hash: digest(token), cookie: cookie(token, lifetimeSeconds) };
}

export function sessionHash(request: Request) {
  const session = (request.headers.get('Cookie') ?? '').split(';').map(value => value.trim())
    .filter(value => value.startsWith(`${name}=`));
  if (session.length !== 1) return null;
  const token = session[0].slice(name.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? digest(token) : null;
}

export const clearSessionCookie = () => cookie('', 0);
