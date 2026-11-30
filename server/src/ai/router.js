import { many, one, q } from '../db.js';
import { decrypt, encrypt } from '../crypto.js';
import { getPreferences } from '../lib/prefs.js';
import { AppError } from '../errors.js';
import { streamOpenAI } from './openai.js';
import { streamAnthropic } from './anthropic.js';
import { streamOllama } from './ollama.js';

export const TASKS = ['chat', 'reasoning', 'vision', 'coding', 'translation', 'summarisation', 'research'];

export const TASK_LABELS = {
  chat: 'Everyday conversation',
  reasoning: 'Complex reasoning',
  vision: 'Images & screenshots',
  coding: 'Programming',
  translation: 'Translation',
  summarisation: 'Document summaries',
  research: 'Research & sources',
};

function hydrate(row) {
  if (!row) return null;
  return {
    id: row.id,
    kind: row.kind,
    label: row.label,
    base_url: row.base_url,
    api_key: decrypt(row.api_key_enc),
    api_key_enc: row.api_key_enc,
    models: Array.isArray(row.models) ? row.models : [],
    default_model: row.default_model,
    last_status: row.last_status,
  };
}

/**
 * OpenAI configured through the environment (OPENAI_API_KEY) is materialised as
 * a normal provider row per user, so testing, model discovery, routing and the
 * Settings list work exactly like a provider added in the UI.
 */
const MANAGED_PREFIX = 'managed-openai-';

export const isManagedProvider = (row) => !!row?.id?.startsWith(MANAGED_PREFIX);

function managedConfig() {
  const apiKey = String(process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey) return null;
  const models = String(process.env.OPENAI_MODELS || '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean)
    .slice(0, 200);
  return {
    kind: 'openai',
    label: 'OpenAI (environment)',
    base_url: String(process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    api_key: apiKey,
    models,
    default_model: String(process.env.OPENAI_MODEL || '').trim() || models[0] || 'gpt-4o-mini',
  };
}

async function ensureManagedProvider(userId) {
  const cfg = managedConfig();
  const id = `${MANAGED_PREFIX}${userId}`;
  if (!cfg) {
    await q('delete from providers where user_id = $1 and id = $2', [userId, id]);
    return null;
  }
  const existing = await one('select * from providers where user_id = $1 and id = $2', [userId, id]);
  if (!existing) {
    await q(
      `insert into providers (id, user_id, kind, label, base_url, api_key_enc, models, default_model)
       values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
      [id, userId, cfg.kind, cfg.label, cfg.base_url, encrypt(cfg.api_key), JSON.stringify(cfg.models), cfg.default_model],
    );
    return null;
  }
  // Keep the row in sync with the environment without touching the user's model choice.
  if (decrypt(existing.api_key_enc) !== cfg.api_key || existing.base_url !== cfg.base_url) {
    await q('update providers set api_key_enc = $1, base_url = $2 where id = $3 and user_id = $4', [
      encrypt(cfg.api_key),
      cfg.base_url,
      id,
      userId,
    ]);
  }
  return null;
}

export async function listProviders(userId) {
  await ensureManagedProvider(userId);
  const rows = await many('select * from providers where user_id = $1 order by created_at asc', [userId]);
  return rows.map(hydrate);
}

export async function getProvider(userId, id) {
  return hydrate(await one('select * from providers where user_id = $1 and id = $2', [userId, id]));
}

export async function getRoutes(userId) {
  const rows = await many('select * from model_routes where user_id = $1', [userId]);
  return Object.fromEntries(rows.map((r) => [r.task, { providerId: r.provider_id, model: r.model }]));
}

function providerSupportsTask(provider, task) {
  // Vision uses the OpenAI-style image_url content parts. Ollama and Anthropic
  // use different payloads, so they are not offered for this route yet.
  if (task === 'vision') return provider.kind === 'openai' || provider.kind === 'custom';
  return true;
}

/**
 * Resolve the provider + model for a task. An explicit override wins, then the
 * user's route, then a sensible default among configured providers.
 */
export async function resolveRoute(userId, task = 'chat', override = null) {
  const providers = await listProviders(userId);
  if (!providers.length) {
    throw new AppError(
      409,
      'no_provider',
      'No AI provider is configured yet. Add one in Settings → Providers to give EVA a brain.',
    );
  }
  const routes = await getRoutes(userId);

  const candidates = [];
  const push = (p, model, source) => {
    if (p && !candidates.some((c) => c.provider.id === p.id && c.model === model)) {
      candidates.push({ provider: p, model: model || p.default_model || p.models[0] || '', source });
    }
  };

  if (override?.providerId) {
    push(providers.find((p) => p.id === override.providerId), override.model, 'override');
  }
  // "Prefer local intelligence" only applies when a local runtime has a model.
  const prefs = await getPreferences(userId);
  if (prefs.device?.preferLocal && task !== 'vision') {
    const local = providers.find((p) => p.kind === 'ollama' && (p.default_model || p.models.length));
    if (local) push(local, prefs.device.localModel || local.default_model || local.models[0], 'local-preference');
  }
  const routed = routes[task];
  if (routed?.providerId) push(providers.find((p) => p.id === routed.providerId), routed.model, 'route');

  const cloud = providers.filter((p) => p.kind !== 'ollama' && p.api_key);
  const local = providers.filter((p) => p.kind === 'ollama');
  for (const p of [...cloud, ...local]) push(p, null, 'default');
  for (const p of providers) push(p, null, 'fallback');

  const viable = candidates.filter((c) => c.model && providerSupportsTask(c.provider, task));
  if (!viable.length) {
    throw new AppError(
      409,
      'no_model',
      'The provider selected for this task has no model set. Open Settings → Providers and choose a model.',
    );
  }
  return viable;
}

async function* adapterStream({ provider, model, messages, tools, temperature, maxTokens, signal }) {
  if (provider.kind === 'anthropic') {
    yield* streamAnthropic({ provider, model, messages, temperature, maxTokens, signal });
    return;
  }
  if (provider.kind === 'ollama') {
    yield* streamOllama({ provider, model, messages, tools, temperature, signal });
    return;
  }
  yield* streamOpenAI({ provider, model, messages, tools, temperature, maxTokens, signal });
}

/**
 * Stream a completion with provider fallback. Yields a `route` event first,
 * then adapter events. Fallback only happens before any text is produced, so a
 * partial answer is never duplicated.
 */
export async function* streamForUser({ userId, task = 'chat', messages, tools, temperature, maxTokens, override, signal }) {
  const candidates = await resolveRoute(userId, task, override);
  let lastError = null;

  for (let i = 0; i < candidates.length; i += 1) {
    const { provider, model } = candidates[i];
    let produced = false;
    try {
      const iterator = adapterStream({ provider, model, messages, tools, temperature, maxTokens, signal });
      let first = true;
      for await (const ev of iterator) {
        if (first) {
          yield { type: 'route', provider: { id: provider.id, label: provider.label, kind: provider.kind }, model, task, fallback: i > 0 };
          first = false;
        }
        if (ev.type === 'text' && ev.text) produced = true;
        yield ev;
      }
      if (first) {
        // Provider answered with no content at all.
        throw Object.assign(new Error('The provider returned an empty response.'), { code: 'empty_response' });
      }
      return;
    } catch (err) {
      lastError = err;
      if (produced) throw err;
      if (i < candidates.length - 1) continue;
    }
  }
  throw lastError || new AppError(502, 'provider_error', 'No AI provider could answer.');
}

/** Non-streaming helper built on the same path. */
export async function completeForUser({ userId, task = 'chat', messages, tools, temperature, maxTokens, override, signal }) {
  let text = '';
  const toolCalls = [];
  let route = null;
  let usage = null;
  for await (const ev of streamForUser({ userId, task, messages, tools, temperature, maxTokens, override, signal })) {
    if (ev.type === 'text') text += ev.text;
    else if (ev.type === 'tool_call') toolCalls.push(ev);
    else if (ev.type === 'route') route = ev;
    else if (ev.type === 'usage') usage = ev.usage;
  }
  return { text, toolCalls, route, usage };
}
