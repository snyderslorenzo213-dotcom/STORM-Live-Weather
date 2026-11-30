import crypto from 'node:crypto';

const RAW_KEY = process.env.APP_ENCRYPTION_KEY || '';
if (!RAW_KEY) {
  console.warn('[crypto] APP_ENCRYPTION_KEY is not set — provider credentials cannot be stored.');
}
const KEY = crypto.createHash('sha256').update(RAW_KEY).digest();

/** AES-256-GCM encrypt. Returns `iv.tag.ciphertext` (base64url parts). */
export function encrypt(plain) {
  if (plain === null || plain === undefined) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ct].map((b) => b.toString('base64url')).join('.');
}

export function decrypt(payload) {
  if (!payload) return null;
  try {
    const [iv, tag, ct] = payload.split('.').map((p) => Buffer.from(p, 'base64url'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function encryptJson(obj) {
  return obj == null ? null : encrypt(JSON.stringify(obj));
}

export function decryptJson(payload) {
  const raw = decrypt(payload);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function maskSecret(value) {
  if (!value) return null;
  const s = String(value);
  if (s.length <= 8) return '••••';
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function token(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function uid() {
  return crypto.randomUUID();
}
