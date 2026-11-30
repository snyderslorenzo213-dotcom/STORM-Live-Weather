import express from 'express';
import { many, one, q } from '../db.js';
import { decryptJson, encrypt, encryptJson, maskSecret, uid } from '../crypto.js';
import { asyncRoute, badRequest, notFound } from '../errors.js';
import { requireUser } from '../auth.js';
import { TASKS, TASK_LABELS, getProvider, listProviders } from '../ai/router.js';
import { pickChatModel, probeOpenAI } from '../ai/openai.js';
import { probeAnthropic } from '../ai/anthropic.js';
import { probeOllama } from '../ai/ollama.js';
import { recordAudit } from '../lib/search.js';

const router = express.Router();

const KINDS = ['openai', 'anthropic', 'ollama', 'custom'];
const DEFAULT_BASE = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  ollama: 'http://host.docker.internal:11434',
  custom: '',
};

export function publicProvider(row) {
  return {
    id: row.id,
    kind: row.kind,
    label: row.label,
    baseUrl: row.base_url,
    hasKey: !!row.api_key_enc,
    apiKeyMasked: maskSecret(row.api_key),
    models: row.models || [],
    defaultModel: row.default_model,
    lastStatus: row.last_status,
    createdAt: row.created_at,
  };
}

function assertUrl(value) {
  try {
    const u = new URL(value);
    if (!['http:', 'https:'].includes(u.protocol)) throw new Error();
    return u.toString().replace(/\/$/, '');
  } catch {
    throw badRequest('Enter a valid http(s) base URL.');
  }
}

async function probe(provider) {
  if (provider.kind === 'anthropic') return probeAnthropic(provider);
  if (provider.kind === 'ollama') return probeOllama(provider);
  return probeOpenAI(provider);
}

router.get(
  '/',
  requireUser,
  asyncRoute(async (req, res) => {
    const rows = await listProviders(req.user.id);
    res.json({ providers: rows.map(publicProvider) });
  }),
);

router.post(
  '/',
  requireUser,
  asyncRoute(async (req, res) => {
    const { kind, label, baseUrl, apiKey, models, defaultModel } = req.body || {};
    if (!KINDS.includes(kind)) throw badRequest('Choose a provider type.');
    const url = assertUrl(baseUrl || DEFAULT_BASE[kind]);
    if (kind !== 'ollama' && !String(apiKey || '').trim()) throw badRequest('An API key is required for cloud providers.');
    const id = uid();
    const list = Array.isArray(models) ? models.filter(Boolean).slice(0, 200) : [];
    await q(
      `insert into providers (id, user_id, kind, label, base_url, api_key_enc, models, default_model)
       values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
      [
        id,
        req.user.id,
        kind,
        String(label || kind).slice(0, 80),
        url,
        apiKey ? encrypt(String(apiKey)) : null,
        JSON.stringify(list),
        defaultModel || list[0] || null,
      ],
    );
    await recordAudit(req.user.id, 'provider.added', { kind, label });
    const provider = await getProvider(req.user.id, id);
    res.status(201).json({ provider: publicProvider(provider) });
  }),
);

router.patch(
  '/:id',
  requireUser,
  asyncRoute(async (req, res) => {
    const existing = await getProvider(req.user.id, req.params.id);
    if (!existing) throw notFound('Provider not found.');
    const { label, baseUrl, apiKey, models, defaultModel, clearKey } = req.body || {};
    const url = baseUrl ? assertUrl(baseUrl) : existing.base_url;
    const keyEnc = clearKey ? null : apiKey ? encrypt(String(apiKey)) : existing.api_key_enc;
    const list = Array.isArray(models) ? models.filter(Boolean).slice(0, 200) : existing.models;
    await q(
      `update providers set label = $1, base_url = $2, api_key_enc = $3, models = $4::jsonb, default_model = $5
        where id = $6 and user_id = $7`,
      [
        String(label ?? existing.label).slice(0, 80),
        url,
        keyEnc,
        JSON.stringify(list),
        defaultModel ?? existing.default_model,
        existing.id,
        req.user.id,
      ],
    );
    const provider = await getProvider(req.user.id, existing.id);
    res.json({ provider: publicProvider(provider) });
  }),
);

router.delete(
  '/:id',
  requireUser,
  asyncRoute(async (req, res) => {
    await q('delete from providers where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    await q('delete from model_routes where provider_id = $1 and user_id = $2', [req.params.id, req.user.id]);
    res.json({ ok: true });
  }),
);

router.post(
  '/:id/test',
  requireUser,
  asyncRoute(async (req, res) => {
    const provider = await getProvider(req.user.id, req.params.id);
    if (!provider) throw notFound('Provider not found.');
    try {
      const result = await probe(provider);
      const models = result.models || [];
      // Adopt a chat-capable default so the provider is usable straight after
      // discovery, without picking an embedding or image model by accident.
      const defaultModel =
        models.length && (!provider.default_model || !models.includes(provider.default_model))
          ? pickChatModel(models)
          : provider.default_model;
      await q(
        `update providers
            set last_status = $1::jsonb,
                models = case when $2::int > 0 then $3::jsonb else models end,
                default_model = $4
          where id = $5 and user_id = $6`,
        [
          JSON.stringify({ ok: true, at: new Date().toISOString(), modelCount: models.length }),
          models.length,
          JSON.stringify(models),
          defaultModel,
          provider.id,
          req.user.id,
        ],
      );
      res.json({ ok: true, models });
    } catch (err) {
      await q('update providers set last_status = $1::jsonb where id = $2 and user_id = $3', [
        JSON.stringify({ ok: false, at: new Date().toISOString(), error: err.message, detail: err.detail || '' }),
        provider.id,
        req.user.id,
      ]);
      res.status(502).json({ ok: false, error: err.message, detail: err.detail || '' });
    }
  }),
);

router.get(
  '/routes/config',
  requireUser,
  asyncRoute(async (req, res) => {
    const rows = await many('select * from model_routes where user_id = $1', [req.user.id]);
    const routes = Object.fromEntries(rows.map((r) => [r.task, { providerId: r.provider_id, model: r.model }]));
    res.json({ tasks: TASKS, labels: TASK_LABELS, routes });
  }),
);

router.put(
  '/routes/config',
  requireUser,
  asyncRoute(async (req, res) => {
    const routes = req.body?.routes || {};
    for (const [task, value] of Object.entries(routes)) {
      if (!TASKS.includes(task)) throw badRequest(`Unknown task “${task}”.`);
      if (!value || !value.providerId) {
        await q('delete from model_routes where user_id = $1 and task = $2', [req.user.id, task]);
        continue;
      }
      const provider = await getProvider(req.user.id, value.providerId);
      if (!provider) throw badRequest('Route points at a provider you do not own.');
      await q(
        `insert into model_routes (user_id, task, provider_id, model) values ($1,$2,$3,$4)
         on conflict (user_id, task) do update set provider_id = excluded.provider_id, model = excluded.model`,
        [req.user.id, task, value.providerId, String(value.model || provider.default_model || '').slice(0, 120)],
      );
    }
    await recordAudit(req.user.id, 'routes.updated', { tasks: Object.keys(routes) });
    const rows = await many('select * from model_routes where user_id = $1', [req.user.id]);
    res.json({ routes: Object.fromEntries(rows.map((r) => [r.task, { providerId: r.provider_id, model: r.model }])) });
  }),
);

/* ---------------- Integrations: search + speech engines ---------------- */

const INTEGRATION_KINDS = ['brave', 'tavily', 'whisper', 'piper', 'azure'];

router.get(
  '/integrations',
  requireUser,
  asyncRoute(async (req, res) => {
    const rows = await many('select * from integrations where user_id = $1', [req.user.id]);
    const configured = new Map(rows.map((r) => [r.kind, r]));
    const integrations = INTEGRATION_KINDS.map((kind) => {
      const row = configured.get(kind);
      const config = row ? decryptJson(row.config_enc) : null;
      const ready =
        kind === 'azure'
          ? !!(config?.apiKey && config?.region)
          : !!config?.apiKey || (!!config?.baseUrl && kind !== 'brave' && kind !== 'tavily');
      return {
        kind,
        label: row?.label || kind,
        configured: ready,
        enabled: row ? row.enabled : false,
        preview: maskSecret(config?.apiKey),
        baseUrl: config?.baseUrl || '',
        region: config?.region || '',
        voice: config?.voice || '',
      };
    });
    res.json({ integrations });
  }),
);

router.put(
  '/integrations/:kind',
  requireUser,
  asyncRoute(async (req, res) => {
    const kind = req.params.kind;
    if (!INTEGRATION_KINDS.includes(kind)) throw badRequest('Unknown integration.');
    const { apiKey, baseUrl, model, label, enabled, region, voice } = req.body || {};
    const existing = await one('select * from integrations where user_id = $1 and kind = $2', [req.user.id, kind]);
    const previous = existing ? decryptJson(existing.config_enc) || {} : {};
    const config = {
      ...previous,
      ...(apiKey ? { apiKey: String(apiKey) } : {}),
      ...(baseUrl !== undefined ? { baseUrl: String(baseUrl).replace(/\/$/, '') } : {}),
      ...(model !== undefined ? { model: String(model) } : {}),
      ...(region !== undefined ? { region: String(region).trim() } : {}),
      ...(voice !== undefined ? { voice: String(voice).trim() } : {}),
    };
    await q(
      `insert into integrations (id, user_id, kind, label, config_enc, enabled) values ($1,$2,$3,$4,$5,$6)
       on conflict (user_id, kind) do update set label = excluded.label, config_enc = excluded.config_enc, enabled = excluded.enabled`,
      [uid(), req.user.id, kind, String(label || kind), encryptJson(config), enabled === false ? false : true],
    );
    await recordAudit(req.user.id, 'integration.updated', { kind });
    res.json({ ok: true, kind, configured: !!config.apiKey || !!config.baseUrl });
  }),
);

router.delete(
  '/integrations/:kind',
  requireUser,
  asyncRoute(async (req, res) => {
    await q('delete from integrations where user_id = $1 and kind = $2', [req.user.id, req.params.kind]);
    res.json({ ok: true });
  }),
);

export default router;
