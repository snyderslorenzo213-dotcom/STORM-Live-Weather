import express from 'express';
import fs from 'node:fs/promises';
import os from 'node:os';
import { many, one, q } from '../db.js';
import { uid } from '../crypto.js';
import { asyncRoute, badRequest, notFound } from '../errors.js';
import { requireUser } from '../auth.js';
import { getPreferences } from '../lib/prefs.js';
import { getProvider, listProviders } from '../ai/router.js';
import { publicProvider } from './providers.js';
import { deleteLocalModel, listLocalModels, localRuntimeStatus, pullLocalModel } from '../ai/ollama.js';
import { recordAudit } from '../lib/search.js';

const router = express.Router();
const DATA_DIR = process.env.DATA_DIR || '/data/files';

/** Models sized for a ~6 GB Android device (Q4 quantised GGUF). */
export const RECOMMENDED = [
  {
    name: 'qwen2.5:1.5b-instruct-q4_K_M',
    label: 'Qwen 2.5 · 1.5B',
    size: '≈ 1.0 GB',
    ram: '~2 GB',
    use: 'Fast everyday conversation',
    note: 'Best starting point for 6 GB phones. Light, quick, good multilingual chat.',
  },
  {
    name: 'llama3.2:3b-instruct-q4_K_M',
    label: 'Llama 3.2 · 3B',
    size: '≈ 2.0 GB',
    ram: '~3.2 GB',
    use: 'Balanced reasoning',
    note: 'Stronger reasoning at the cost of speed. Comfortable on 6 GB if you close other apps.',
  },
  {
    name: 'gemma2:2b-instruct-q4_K_M',
    label: 'Gemma 2 · 2B',
    size: '≈ 1.6 GB',
    ram: '~2.6 GB',
    use: 'Compact and fluent',
    note: 'Good writing quality for its size.',
  },
  {
    name: 'qwen2.5-coder:1.5b-instruct-q4_K_M',
    label: 'Qwen 2.5 Coder · 1.5B',
    size: '≈ 1.0 GB',
    ram: '~2 GB',
    use: 'Programming help',
    note: 'Pairs with the coding route in the AI router.',
  },
  {
    name: 'llava:7b-v1.6-q4_K_M',
    label: 'LLaVA 1.6 · 7B (vision)',
    size: '≈ 4.7 GB',
    ram: '~6.5 GB',
    use: 'Offline image understanding',
    note: 'Only for 8 GB+ devices. Do not enable on a 6 GB phone.',
  },
];

async function storageInfo() {
  try {
    const stats = await fs.statfs(DATA_DIR);
    return {
      totalBytes: Number(stats.blocks) * Number(stats.bsize),
      freeBytes: Number(stats.bavail) * Number(stats.bsize),
    };
  } catch {
    return { totalBytes: 0, freeBytes: 0 };
  }
}

async function ollamaProvider(userId) {
  const providers = await listProviders(userId);
  return providers.find((p) => p.kind === 'ollama') || null;
}

router.get(
  '/status',
  requireUser,
  asyncRoute(async (req, res) => {
    const prefs = await getPreferences(req.user.id);
    const provider = await ollamaProvider(req.user.id);
    const storage = await storageInfo();
    let runtime = { online: false, version: null, running: [] };
    let models = [];
    if (provider) {
      runtime = await localRuntimeStatus(provider);
      if (runtime.online) {
        try {
          models = await listLocalModels(provider);
        } catch {
          models = [];
        }
      }
    }
    res.json({
      configured: !!provider,
      runtimeUrl: provider?.base_url || prefs.device.localRuntimeUrl || '',
      runtime,
      models,
      selectedModel: prefs.device.localModel || provider?.default_model || '',
      preferLocal: !!prefs.device.preferLocal,
      storage,
      recommended: RECOMMENDED,
      hostMemory: { totalBytes: os.totalmem(), freeBytes: os.freemem() },
      note:
        'Local inference runs on a llama.cpp-compatible runtime (Ollama) reachable from EVA. On Android this is the on-device engine; here it can be a runtime on your machine or a Termux install.',
    });
  }),
);

router.post(
  '/runtime',
  requireUser,
  asyncRoute(async (req, res) => {
    const raw = String(req.body?.baseUrl || '').trim();
    let url;
    try {
      const parsed = new URL(raw);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error();
      url = parsed.toString().replace(/\/$/, '');
    } catch {
      throw badRequest('Enter a valid runtime URL, e.g. http://192.168.1.20:11434');
    }
    const existing = await ollamaProvider(req.user.id);
    let id;
    if (existing) {
      id = existing.id;
      await q('update providers set base_url = $1, label = $2 where id = $3 and user_id = $4', [url, 'Local runtime', id, req.user.id]);
    } else {
      id = uid();
      await q(
        `insert into providers (id, user_id, kind, label, base_url, models, default_model)
         values ($1,$2,'ollama','Local runtime',$3,'[]'::jsonb,null)`,
        [id, req.user.id, url],
      );
    }
    await q(`update user_preferences set device = jsonb_set(device, '{localRuntimeUrl}', to_jsonb($1::text)), updated_at = now() where user_id = $2`, [
      url,
      req.user.id,
    ]);
    const provider = await getProvider(req.user.id, id);
    const runtime = await localRuntimeStatus(provider);
    await recordAudit(req.user.id, 'local.runtime_configured', { url, online: runtime.online });
    res.json({ provider: publicProvider(provider), runtime });
  }),
);

router.post(
  '/pull',
  requireUser,
  asyncRoute(async (req, res) => {
    const provider = await ollamaProvider(req.user.id);
    if (!provider) throw badRequest('Configure a local runtime first.', 'no_runtime');
    const model = String(req.body?.model || '').trim();
    if (!model) throw badRequest('Choose a model to install.');
    res.setHeader('content-type', 'text/event-stream; charset=utf-8');
    res.setHeader('cache-control', 'no-cache, no-transform');
    res.setHeader('connection', 'keep-alive');
    res.flushHeaders?.();
    const send = (event, data) => {
      if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    try {
      await pullLocalModel(provider, model, (progress) => {
        send('progress', {
          status: progress.status || '',
          completed: progress.completed || 0,
          total: progress.total || 0,
          percent: progress.total ? Math.round((progress.completed / progress.total) * 100) : null,
        });
      });
      const models = await listLocalModels(provider);
      const target = models.find((m) => m.name === model) || models.find((m) => m.name.startsWith(model.split(':')[0]));
      if (target) {
        await q(`update providers set models = $1::jsonb, default_model = coalesce(default_model, $2) where id = $3 and user_id = $4`, [
          JSON.stringify(models.map((m) => m.name)),
          target.name,
          provider.id,
          req.user.id,
        ]);
      }
      send('done', { ok: true, model: target?.name || model });
      res.end();
    } catch (err) {
      send('error', { message: err.message });
      res.end();
    }
  }),
);

router.delete(
  '/models/:name',
  requireUser,
  asyncRoute(async (req, res) => {
    const provider = await ollamaProvider(req.user.id);
    if (!provider) throw notFound('No local runtime configured.');
    await deleteLocalModel(provider, decodeURIComponent(req.params.name));
    const models = await listLocalModels(provider).catch(() => []);
    await q('update providers set models = $1::jsonb where id = $2 and user_id = $3', [
      JSON.stringify(models.map((m) => m.name)),
      provider.id,
      req.user.id,
    ]);
    await recordAudit(req.user.id, 'local.model_deleted', { model: req.params.name });
    res.json({ ok: true, models });
  }),
);

router.post(
  '/select',
  requireUser,
  asyncRoute(async (req, res) => {
    const provider = await ollamaProvider(req.user.id);
    if (!provider) throw badRequest('Configure a local runtime first.', 'no_runtime');
    const model = String(req.body?.model || '').trim();
    if (!model) throw badRequest('Choose an installed model.');
    await q('update providers set default_model = $1 where id = $2 and user_id = $3', [model, provider.id, req.user.id]);
    await q(
      `update user_preferences set device = jsonb_set(device, '{localModel}', to_jsonb($1::text)), updated_at = now() where user_id = $2`,
      [model, req.user.id],
    );
    res.json({ ok: true, model });
  }),
);

router.post(
  '/prefer-local',
  requireUser,
  asyncRoute(async (req, res) => {
    const preferLocal = !!req.body?.preferLocal;
    await q(
      `update user_preferences set device = jsonb_set(device, '{preferLocal}', to_jsonb($1::boolean)), updated_at = now() where user_id = $2`,
      [preferLocal, req.user.id],
    );
    res.json({ ok: true, preferLocal });
  }),
);

export default router;
