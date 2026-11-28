import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';

export type CampusCredentials = { nim: string; password: string };

export function campusCredentials(value: unknown): CampusCredentials | null {
  if (!value || typeof value !== 'object' || !('nim' in value) || !('password' in value)) return null;
  const { nim, password } = value;
  if (typeof nim !== 'string' || !/^\d{1,30}$/.test(nim) || typeof password !== 'string' || !password.trim() || password.length > 256) return null;
  return { nim, password };
}

export function credentialVault(encodedKey: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(encodedKey)) throw new Error('Invalid credential key');
  const root = Buffer.from(encodedKey, 'base64url');
  if (root.toString('base64url') !== encodedKey) throw new Error('Invalid credential key');
  const derive = (purpose: string) => Buffer.from(hkdfSync('sha256', root, 'biruscraper/v1', purpose, 32));
  const encryptionKey = derive('campus-credentials');
  const fingerprintKey = derive('campus-identity');
  const context = (owner: string) => Buffer.from(`biruscraper:v1:${owner}`);

  return {
    fingerprint(nim: string) {
      return createHmac('sha256', fingerprintKey).update(nim).digest('hex');
    },
    seal(owner: string, credentials: CampusCredentials) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
      cipher.setAAD(context(owner));
      const payload = Buffer.concat([cipher.update(JSON.stringify(credentials), 'utf8'), cipher.final()]);
      return ['v1', iv, cipher.getAuthTag(), payload].map(part => typeof part === 'string' ? part : part.toString('base64url')).join('.');
    },
    open(owner: string, sealed: string) {
      const [version, iv, tag, payload, extra] = sealed.split('.');
      if (version !== 'v1' || !iv || !tag || !payload || extra !== undefined) throw new Error('Invalid credential envelope');
      const decipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(iv, 'base64url'), { authTagLength: 16 });
      decipher.setAAD(context(owner));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      const plaintext = Buffer.concat([decipher.update(Buffer.from(payload, 'base64url')), decipher.final()]);
      try {
        const credentials = campusCredentials(JSON.parse(plaintext.toString('utf8')));
        if (!credentials) throw new Error('Invalid credential contents');
        return credentials;
      } finally {
        plaintext.fill(0);
      }
    },
  };
}
