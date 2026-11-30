import express from 'express';
import bcrypt from 'bcryptjs';
import { many, one, q } from '../db.js';
import { uid } from '../crypto.js';
import { AppError, asyncRoute, badRequest, unauthorized } from '../errors.js';
import {
  COOKIE_NAME,
  cookieOptions,
  createSession,
  destroyAllSessions,
  destroySession,
  rateLimit,
  requireUser,
} from '../auth.js';
import { ensurePreferences } from '../lib/prefs.js';
import { recordAudit } from '../lib/search.js';

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function publicUser(row) {
  return { id: row.id, email: row.email, displayName: row.display_name, createdAt: row.created_at };
}

router.post(
  '/register',
  rateLimit('register', 10, 60 * 60 * 1000),
  asyncRoute(async (req, res) => {
    const { email, password, displayName } = req.body || {};
    if (!EMAIL_RE.test(String(email || ''))) throw badRequest('Enter a valid email address.');
    if (String(password || '').length < 8) throw badRequest('Use at least 8 characters for your password.');
    const existing = await one('select id from users where lower(email) = lower($1)', [email]);
    if (existing) throw new AppError(409, 'email_taken', 'An account with that email already exists.');
    const id = uid();
    const hash = await bcrypt.hash(String(password), 12);
    await q('insert into users (id, email, password_hash, display_name) values ($1,$2,$3,$4)', [
      id,
      String(email).trim(),
      hash,
      String(displayName || 'Friend').slice(0, 80) || 'Friend',
    ]);
    await ensurePreferences(id);
    const raw = await createSession(id, req.get('user-agent'));
    res.cookie(COOKIE_NAME, raw, cookieOptions());
    await recordAudit(id, 'account.created', {});
    res.status(201).json({ user: { id, email: String(email).trim(), displayName: String(displayName || 'Friend') } });
  }),
);

router.post(
  '/login',
  rateLimit('login', 20, 15 * 60 * 1000),
  asyncRoute(async (req, res) => {
    const { email, password } = req.body || {};
    const row = await one('select * from users where lower(email) = lower($1)', [String(email || '')]);
    const ok = row ? await bcrypt.compare(String(password || ''), row.password_hash) : false;
    if (!ok) throw new AppError(401, 'invalid_credentials', 'Email or password is incorrect.');
    const raw = await createSession(row.id, req.get('user-agent'));
    res.cookie(COOKIE_NAME, raw, cookieOptions());
    await recordAudit(row.id, 'account.login', {});
    res.json({ user: publicUser(row) });
  }),
);

router.post(
  '/logout',
  asyncRoute(async (req, res) => {
    await destroySession(req.cookies?.[COOKIE_NAME]);
    res.clearCookie(COOKIE_NAME, { ...cookieOptions(), maxAge: undefined });
    res.json({ ok: true });
  }),
);

router.get(
  '/me',
  requireUser,
  asyncRoute(async (req, res) => {
    const preferences = await ensurePreferences(req.user.id);
    res.json({ user: req.user, preferences });
  }),
);

router.patch(
  '/me',
  requireUser,
  asyncRoute(async (req, res) => {
    const name = String(req.body?.displayName || '').trim();
    if (!name || name.length > 80) throw badRequest('Display name must be 1–80 characters.');
    await q('update users set display_name = $1, updated_at = now() where id = $2', [name, req.user.id]);
    res.json({ ok: true, user: { ...req.user, displayName: name } });
  }),
);

router.post(
  '/password',
  requireUser,
  asyncRoute(async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (String(newPassword || '').length < 8) throw badRequest('Use at least 8 characters for the new password.');
    const row = await one('select password_hash from users where id = $1', [req.user.id]);
    if (!row || !(await bcrypt.compare(String(currentPassword || ''), row.password_hash))) {
      throw new AppError(401, 'invalid_credentials', 'Your current password is incorrect.');
    }
    const hash = await bcrypt.hash(String(newPassword), 12);
    await q('update users set password_hash = $1, updated_at = now() where id = $2', [hash, req.user.id]);
    await destroyAllSessions(req.user.id, req.cookies?.[COOKIE_NAME]);
    await recordAudit(req.user.id, 'account.password_changed', {});
    res.json({ ok: true });
  }),
);

router.get(
  '/sessions',
  requireUser,
  asyncRoute(async (req, res) => {
    const rows = await many(
      'select id, user_agent, created_at, last_seen, expires_at from sessions where user_id = $1 order by last_seen desc',
      [req.user.id],
    );
    res.json({ sessions: rows });
  }),
);

router.delete(
  '/sessions/:id',
  requireUser,
  asyncRoute(async (req, res) => {
    await q('delete from sessions where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    res.json({ ok: true });
  }),
);

router.post(
  '/adult/verify',
  requireUser,
  rateLimit('adult-pin', 10, 10 * 60 * 1000),
  asyncRoute(async (req, res) => {
    const row = await one('select adult_pin_hash from user_preferences where user_id = $1', [req.user.id]);
    if (!row?.adult_pin_hash) throw badRequest('No adult-mode PIN is set. Enable adult mode in Settings first.', 'no_pin');
    const ok = await bcrypt.compare(String(req.body?.pin || ''), row.adult_pin_hash);
    res.json({ ok });
  }),
);

export default router;
