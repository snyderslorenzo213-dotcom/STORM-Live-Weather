import { one, q } from './db.js';
import { sha256, token, uid } from './crypto.js';
import { unauthorized, forbidden } from './errors.js';

export const COOKIE_NAME = 'eva_session';
const SESSION_DAYS = 30;

export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
    path: '/',
  };
}

export async function createSession(userId, userAgent = '') {
  const raw = token(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await q(
    `insert into sessions (id, user_id, token_hash, user_agent, expires_at) values ($1,$2,$3,$4,$5)`,
    [uid(), userId, sha256(raw), String(userAgent).slice(0, 300), expires],
  );
  return raw;
}

export async function destroySession(raw) {
  if (!raw) return;
  await q('delete from sessions where token_hash = $1', [sha256(raw)]);
}

export async function destroyAllSessions(userId, exceptRaw) {
  if (exceptRaw) {
    await q('delete from sessions where user_id = $1 and token_hash <> $2', [userId, sha256(exceptRaw)]);
  } else {
    await q('delete from sessions where user_id = $1', [userId]);
  }
}

/** Resolve the signed-in user from the session cookie, or null. */
export async function resolveUser(req) {
  const raw = req.cookies?.[COOKIE_NAME];
  if (!raw) return null;
  const row = await one(
    `select s.id as session_id, s.expires_at, u.id, u.email, u.display_name, u.created_at
       from sessions s join users u on u.id = s.user_id
      where s.token_hash = $1`,
    [sha256(raw)],
  );
  if (!row) return null;
  if (new Date(row.expires_at) < new Date()) {
    await q('delete from sessions where id = $1', [row.session_id]);
    return null;
  }
  // Touch at most once an hour to avoid a write on every request.
  await q(`update sessions set last_seen = now() where id = $1 and last_seen < now() - interval '1 hour'`, [
    row.session_id,
  ]);
  return { id: row.id, email: row.email, displayName: row.display_name, createdAt: row.created_at };
}

export async function requireUser(req, _res, next) {
  try {
    const user = await resolveUser(req);
    if (!user) throw unauthorized();
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * CSRF hardening for state-changing requests: same-site cookies plus a custom
 * header that a cross-site form cannot set. The client always sends it.
 */
export function csrfGuard(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-eva-client') !== 'web') {
    return next(forbidden('Missing client header.'));
  }
  next();
}

/** Tiny in-memory rate limiter for auth endpoints. */
const buckets = new Map();
export function rateLimit(key, limit, windowMs) {
  return (req, _res, next) => {
    const id = `${key}:${req.ip}`;
    const now = Date.now();
    const bucket = buckets.get(id) || { count: 0, reset: now + windowMs };
    if (now > bucket.reset) {
      bucket.count = 0;
      bucket.reset = now + windowMs;
    }
    bucket.count += 1;
    buckets.set(id, bucket);
    if (bucket.count > limit) {
      return next(Object.assign(new Error('Too many attempts. Try again shortly.'), { status: 429, code: 'rate_limited' }));
    }
    next();
  };
}
