import { createHash, randomBytes } from 'node:crypto';
import { bearer } from './http.ts';

const prefix = 'birus_agent_';
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export function createAgentToken() {
  const token = prefix + randomBytes(32).toString('base64url');
  return { token, hash: digest(token) };
}

export function agentTokenHash(request: Request) {
  const token = bearer(request);
  return token?.startsWith(prefix) && /^[A-Za-z0-9_-]{43}$/.test(token.slice(prefix.length)) ? digest(token) : null;
}
