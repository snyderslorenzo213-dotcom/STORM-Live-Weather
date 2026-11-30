import express from 'express';
import { many, one, q } from '../db.js';
import { decryptJson, encryptJson, maskSecret, uid } from '../crypto.js';
import { AppError, asyncRoute, badRequest, notFound } from '../errors.js';
import { requireUser } from '../auth.js';
import { getPreferences } from '../lib/prefs.js';
import { executeTool } from '../ai/tools.js';
import { recordAudit } from '../lib/search.js';
import { BUILTIN_PLUGINS, findPlugin } from '../plugins/builtin.js';
import { safeFetch } from '../lib/http.js';
import { consumeApproval, createApproval } from '../lib/approvals.js';

const router = express.Router();

const PERMISSION_LABELS = {
  'memory:read': 'Read your approved memories',
  'memory:write': 'Save new memories',
  'files:read': 'Read files you uploaded',
  network: 'Access the internet',
  'external:execute': 'Call an external tool endpoint you configure',
  'phone:actions': 'Request phone actions (always requires your approval)',
};

function publicPlugin(def, row) {
  const config = row?.config_enc ? decryptJson(row.config_enc) || {} : {};
  const masked = {};
  for (const field of def.configFields || []) {
    const value = config[field.key];
    masked[field.key] = field.secret ? maskSecret(value) : value || '';
  }
  return {
    key: def.key,
    name: def.name,
    description: def.description,
    category: def.category,
    permissions: def.permissions,
    permissionLabels: Object.fromEntries(def.permissions.map((p) => [p, PERMISSION_LABELS[p] || p])),
    tools: def.tools,
    builtin: !!def.builtin,
    requiresConfig: !!def.requiresConfig,
    configFields: def.configFields || [],
    configPreview: masked,
    installed: !!row,
    enabled: row ? row.enabled : false,
    status: row ? row.status : 'available',
    lastError: row?.last_error || null,
    grantedPermissions: row?.permissions || [],
    installedAt: row?.installed_at || null,
  };
}

router.get(
  '/',
  requireUser,
  asyncRoute(async (req, res) => {
    const rows = await many('select * from plugins where user_id = $1', [req.user.id]);
    const byKey = new Map(rows.map((r) => [r.plugin_key, r]));
    const catalog = BUILTIN_PLUGINS.map((def) => publicPlugin(def, byKey.get(def.key)));
    res.json({
      catalog,
      installedCount: rows.length,
      enabledCount: rows.filter((r) => r.enabled).length,
      permissionLabels: PERMISSION_LABELS,
    });
  }),
);

router.post(
  '/:key/install',
  requireUser,
  asyncRoute(async (req, res) => {
    const def = findPlugin(req.params.key);
    if (!def) throw notFound('Unknown plugin.');
    const granted = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
    const unknown = granted.filter((p) => !def.permissions.includes(p));
    if (unknown.length) throw badRequest(`Unknown permission: ${unknown.join(', ')}`);
    const missing = def.permissions.filter((p) => !granted.includes(p));
    if (missing.length) {
      throw new AppError(400, 'permissions_required', `This plugin declares permissions you must grant: ${missing.join(', ')}`, { missing });
    }
    const config = req.body?.config || {};
    if (def.requiresConfig) {
      for (const field of def.configFields || []) {
        if (field.required && !String(config[field.key] || '').trim()) throw badRequest(`${field.label} is required.`);
      }
    }
    await q(
      `insert into plugins (user_id, plugin_key, enabled, config_enc, permissions, status)
       values ($1,$2,true,$3,$4::jsonb,'connected')
       on conflict (user_id, plugin_key) do update set enabled = true, config_enc = excluded.config_enc,
         permissions = excluded.permissions, status = 'connected', last_error = null`,
      [req.user.id, def.key, Object.keys(config).length ? encryptJson(config) : null, JSON.stringify(granted)],
    );
    await recordAudit(req.user.id, 'plugin.installed', { key: def.key, permissions: granted });
    res.status(201).json({ ok: true });
  }),
);

router.patch(
  '/:key',
  requireUser,
  asyncRoute(async (req, res) => {
    const def = findPlugin(req.params.key);
    if (!def) throw notFound('Unknown plugin.');
    const row = await one('select * from plugins where user_id = $1 and plugin_key = $2', [req.user.id, def.key]);
    if (!row) throw notFound('Plugin is not installed.');
    const { enabled, permissions, config } = req.body || {};
    let nextPermissions = row.permissions;
    if (Array.isArray(permissions)) {
      const unknown = permissions.filter((p) => !def.permissions.includes(p));
      if (unknown.length) throw badRequest(`Unknown permission: ${unknown.join(', ')}`);
      nextPermissions = permissions;
    }
    let nextConfig = row.config_enc;
    if (config && typeof config === 'object') {
      const existing = decryptJson(row.config_enc) || {};
      const merged = { ...existing };
      for (const [k, v] of Object.entries(config)) {
        if (v === '' || v === null) delete merged[k];
        else merged[k] = v;
      }
      nextConfig = Object.keys(merged).length ? encryptJson(merged) : null;
    }
    await q('update plugins set enabled = $1, permissions = $2::jsonb, config_enc = $3 where user_id = $4 and plugin_key = $5', [
      enabled === undefined ? row.enabled : !!enabled,
      JSON.stringify(nextPermissions),
      nextConfig,
      req.user.id,
      def.key,
    ]);
    await recordAudit(req.user.id, 'plugin.updated', { key: def.key, enabled: enabled ?? row.enabled });
    res.json({ ok: true });
  }),
);

router.delete(
  '/:key',
  requireUser,
  asyncRoute(async (req, res) => {
    await q('delete from plugins where user_id = $1 and plugin_key = $2', [req.user.id, req.params.key]);
    await recordAudit(req.user.id, 'plugin.uninstalled', { key: req.params.key });
    res.json({ ok: true });
  }),
);

router.post(
  '/:key/test',
  requireUser,
  asyncRoute(async (req, res) => {
    const def = findPlugin(req.params.key);
    if (!def) throw notFound('Unknown plugin.');
    const row = await one('select * from plugins where user_id = $1 and plugin_key = $2', [req.user.id, def.key]);
    if (!row) throw notFound('Plugin is not installed.');
    if (def.builtin) {
      await q(`update plugins set status = 'connected', last_error = null where user_id = $1 and plugin_key = $2`, [req.user.id, def.key]);
      res.json({ ok: true, message: 'Built-in plugin is ready.' });
      return;
    }
    try {
      const config = decryptJson(row.config_enc) || {};
      const response = await safeFetch(config.endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(config.token ? { authorization: `Bearer ${config.token}` } : {}),
        },
        body: JSON.stringify({ tool: 'ping', arguments: {} }),
      }, { allowPrivate: true });
      if (!response.ok) throw new Error(`Endpoint returned HTTP ${response.status}.`);
      await q(`update plugins set status = 'connected', last_error = null where user_id = $1 and plugin_key = $2`, [req.user.id, def.key]);
      res.json({ ok: true, message: 'Endpoint responded.' });
    } catch (err) {
      await q(`update plugins set status = 'error', last_error = $1 where user_id = $2 and plugin_key = $3`, [
        String(err.message).slice(0, 500),
        req.user.id,
        def.key,
      ]);
      res.status(502).json({ ok: false, error: err.message });
    }
  }),
);

router.post(
  '/:key/tools/:tool',
  requireUser,
  asyncRoute(async (req, res) => {
    const def = findPlugin(req.params.key);
    if (!def) throw notFound('Unknown plugin.');
    const toolName = req.params.tool;
    if (!def.tools.some((t) => t.name === toolName)) throw badRequest('That tool is not part of this plugin.');
    const row = await one('select * from plugins where user_id = $1 and plugin_key = $2', [req.user.id, def.key]);
    if (!row) throw notFound('Plugin is not installed.');
    if (!row.enabled) throw new AppError(403, 'plugin_disabled', 'This plugin is disabled.');
    const prefs = await getPreferences(req.user.id);

    if (def.builtin) {
      const needed = {
        memory_search: ['memory:read'],
        memory_save: ['memory:write'],
        list_files: ['files:read'],
        read_file: ['files:read'],
        web_fetch: ['network'],
      }[toolName] || [];
      const missing = needed.filter((p) => !row.permissions.includes(p));
      if (missing.length) throw new AppError(403, 'permission_denied', `This plugin is missing permissions: ${missing.join(', ')}`);
      const result = await executeTool({
        name: toolName,
        args: req.body?.args || {},
        userId: req.user.id,
        prefs,
        allowNetwork: row.permissions.includes('network'),
      });
      if (!result.ok) await q(`update plugins set last_error = $1 where user_id = $2 and plugin_key = $3`, [result.error, req.user.id, def.key]);
      res.json({ ok: result.ok, label: result.label, result: result.result ?? null, error: result.error || null });
      return;
    }

    if (!row.permissions.includes('external:execute')) {
      throw new AppError(403, 'permission_denied', 'Grant the “Call an external tool endpoint” permission first.');
    }
    const payload = { pluginKey: def.key, tool: toolName, args: req.body?.args || {} };
    if (prefs.privacy.requireApprovalSensitive && !req.body?.approvalId) {
      const actionId = await createApproval(req.user.id, 'plugin_tool', `Run ${def.name} · ${toolName}`, payload);
      res.status(428).json({
        code: 'approval_required',
        actionId,
        message: 'This plugin calls an external service. Approve the action to continue.',
      });
      return;
    }
    if (req.body?.approvalId) {
      await consumeApproval(req.user.id, req.body.approvalId, {
        kind: 'plugin_tool',
        match: { pluginKey: def.key, tool: toolName },
      });
    }
    try {
      const config = decryptJson(row.config_enc) || {};
      if (!config.endpoint) throw new Error('No endpoint configured.');
      const response = await safeFetch(
        config.endpoint,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(config.token ? { authorization: `Bearer ${config.token}` } : {}),
          },
          body: JSON.stringify({ tool: toolName, arguments: req.body?.args || {}, user: { id: req.user.id } }),
        },
        // The endpoint is configured by the user (often a LAN service), so it may
        // legitimately be a private address; the SSRF guard still applies to
        // arbitrary research URLs.
        { timeoutMs: 20000, allowPrivate: true },
      );
      const text = (await response.text()).slice(0, 20000);
      if (!response.ok) throw new Error(`Endpoint returned HTTP ${response.status}.`);
      let result;
      try {
        result = JSON.parse(text);
      } catch {
        result = { text };
      }
      await q(`update plugins set status = 'connected', last_error = null where user_id = $1 and plugin_key = $2`, [req.user.id, def.key]);
      await recordAudit(req.user.id, 'plugin.tool_called', { key: def.key, tool: toolName });
      res.json({ ok: true, result, untrusted: true });
    } catch (err) {
      await q(`update plugins set status = 'error', last_error = $1 where user_id = $2 and plugin_key = $3`, [
        String(err.message).slice(0, 500),
        req.user.id,
        def.key,
      ]);
      res.status(502).json({ ok: false, error: err.message });
    }
  }),
);

export default router;
