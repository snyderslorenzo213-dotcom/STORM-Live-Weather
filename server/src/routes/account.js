import express from 'express';
import bcrypt from 'bcryptjs';
import fs from 'node:fs/promises';
import { many, one, q } from '../db.js';
import { asyncRoute, AppError, badRequest } from '../errors.js';
import { COOKIE_NAME, cookieOptions, requireUser } from '../auth.js';
import { getPreferences } from '../lib/prefs.js';
import { maskSecret } from '../crypto.js';
import { recordAudit } from '../lib/search.js';

const router = express.Router();

router.get(
  '/usage',
  requireUser,
  asyncRoute(async (req, res) => {
    const [conversations, messages, memories, files, plugins] = await Promise.all([
      one('select count(*)::int as n from conversations where user_id = $1', [req.user.id]),
      one('select count(*)::int as n from messages where user_id = $1', [req.user.id]),
      one('select count(*)::int as n from memories where user_id = $1', [req.user.id]),
      one('select count(*)::int as n, coalesce(sum(size),0)::bigint as bytes from files where user_id = $1', [req.user.id]),
      one('select count(*)::int as n from plugins where user_id = $1', [req.user.id]),
    ]);
    res.json({
      conversations: conversations.n,
      messages: messages.n,
      memories: memories.n,
      files: files.n,
      fileBytes: Number(files.bytes),
      plugins: plugins.n,
    });
  }),
);

router.get(
  '/export',
  requireUser,
  asyncRoute(async (req, res) => {
    const [prefs, conversations, messages, memories, files, providers, routes, plugins, actions, mcp, integrations, audit] =
      await Promise.all([
        getPreferences(req.user.id),
        many('select * from conversations where user_id = $1 order by created_at asc', [req.user.id]),
        many('select id, conversation_id, role, content, model, attachments, tool_trace, created_at from messages where user_id = $1 order by created_at asc', [req.user.id]),
        many('select * from memories where user_id = $1 order by created_at asc', [req.user.id]),
        many('select id, name, mime, size, kind, analysis, created_at from files where user_id = $1 order by created_at asc', [req.user.id]),
        many('select id, kind, label, base_url, models, default_model from providers where user_id = $1', [req.user.id]),
        many('select task, provider_id, model from model_routes where user_id = $1', [req.user.id]),
        many('select plugin_key, enabled, permissions, status, installed_at from plugins where user_id = $1', [req.user.id]),
        many('select id, kind, title, payload, status, created_at, decided_at from actions where user_id = $1 order by created_at asc', [req.user.id]),
        many('select id, name, url, enabled, last_status from mcp_servers where user_id = $1', [req.user.id]),
        many('select kind, label, enabled from integrations where user_id = $1', [req.user.id]),
        many('select event, detail, created_at from audit_log where user_id = $1 order by created_at asc', [req.user.id]),
      ]);

    const payload = {
      app: 'EVA',
      exportedAt: new Date().toISOString(),
      account: { id: req.user.id, email: req.user.email, displayName: req.user.displayName, createdAt: req.user.createdAt },
      preferences: { ...prefs, hasAdultPin: undefined },
      conversations,
      messages,
      memories,
      files,
      providers: providers.map((p) => ({ ...p, apiKey: undefined })),
      modelRoutes: routes,
      plugins,
      actions,
      mcpServers: mcp,
      integrations,
      auditLog: audit,
      note: 'API keys, passwords and PINs are never included in exports.',
    };
    await recordAudit(req.user.id, 'account.exported', {});
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="eva-export-${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  }),
);

router.delete(
  '/',
  requireUser,
  asyncRoute(async (req, res) => {
    const password = String(req.body?.password || '');
    const row = await one('select password_hash from users where id = $1', [req.user.id]);
    if (!row || !(await bcrypt.compare(password, row.password_hash))) {
      throw new AppError(401, 'invalid_credentials', 'Enter your password to delete the account.');
    }
    const files = await many('select storage_path from files where user_id = $1', [req.user.id]);
    await q('delete from users where id = $1', [req.user.id]);
    await Promise.all(files.map((f) => fs.unlink(f.storage_path).catch(() => {})));
    res.clearCookie(COOKIE_NAME, { ...cookieOptions(), maxAge: undefined });
    res.json({ ok: true });
  }),
);

router.get(
  '/masked',
  requireUser,
  asyncRoute(async (req, res) => {
    const providers = await many('select label, api_key_enc from providers where user_id = $1', [req.user.id]);
    res.json({ providers: providers.map((p) => ({ label: p.label, key: maskSecret(p.api_key_enc) })) });
  }),
);

export default router;
