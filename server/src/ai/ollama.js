import { ProviderError, ndjson } from './base.js';

function endpoint(provider, suffix) {
  const base = String(provider.base_url || 'http://host.docker.internal:11434').replace(/\/+$/, '');
  return `${base}${suffix}`;
}

/** Stream from a local Ollama / llama.cpp server (GGUF models, offline). */
export async function* streamOllama({ provider, model, messages, tools, temperature = 0.7, signal }) {
  const res = await fetch(endpoint(provider, '/api/chat'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: messages.map((m) => ({ role: m.role, content: String(m.content ?? '') })),
      stream: true,
      options: { temperature },
      ...(tools && tools.length ? { tools } : {}),
    }),
    signal,
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new ProviderError(
      res.status === 404
        ? 'The local model is not installed on the runtime. Open Offline Intelligence to install one.'
        : 'The local AI runtime could not answer. Check that it is running and reachable.',
      { status: 502, detail: detail.slice(0, 600), code: 'local_runtime_error' },
    );
  }

  for await (const line of ndjson(res.body)) {
    let json;
    try {
      json = JSON.parse(line);
    } catch {
      continue;
    }
    if (json.error) throw new ProviderError(String(json.error), { status: 502, code: 'local_runtime_error' });
    const msg = json.message || {};
    if (msg.content) yield { type: 'text', text: msg.content };
    if (Array.isArray(msg.tool_calls)) {
      for (const tc of msg.tool_calls) {
        yield {
          type: 'tool_call',
          id: `call_${Math.random().toString(36).slice(2)}`,
          name: tc.function?.name,
          arguments: tc.function?.arguments || {},
        };
      }
    }
    if (json.done) {
      if (json.prompt_eval_count || json.eval_count) {
        yield { type: 'usage', usage: { prompt_tokens: json.prompt_eval_count, completion_tokens: json.eval_count } };
      }
      yield { type: 'done', finishReason: json.done_reason || 'stop' };
    }
  }
}

export async function probeOllama(provider) {
  const res = await fetch(endpoint(provider, '/api/tags'), { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new ProviderError('Local runtime is not responding.', { status: 502, code: 'local_runtime_error' });
  const json = await res.json();
  return { ok: true, models: (json.models || []).map((m) => m.name).filter(Boolean) };
}

export async function listLocalModels(provider) {
  const res = await fetch(endpoint(provider, '/api/tags'), { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new ProviderError('Local runtime is not responding.', { status: 502, code: 'local_runtime_error' });
  const json = await res.json();
  return (json.models || []).map((m) => ({
    name: m.name,
    sizeBytes: m.size || 0,
    family: m.details?.family || '',
    parameters: m.details?.parameter_size || '',
    quantisation: m.details?.quantization_level || '',
    modifiedAt: m.modified_at,
  }));
}

export async function localRuntimeStatus(provider) {
  try {
    const res = await fetch(endpoint(provider, '/api/version'), { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return { online: false, version: null };
    const json = await res.json();
    const ps = await fetch(endpoint(provider, '/api/ps'), { signal: AbortSignal.timeout(4000) }).catch(() => null);
    let running = [];
    if (ps?.ok) {
      const data = await ps.json().catch(() => ({}));
      running = (data.models || []).map((m) => ({ name: m.name, sizeBytes: m.size || 0, sizeVram: m.size_vram || 0 }));
    }
    return { online: true, version: json.version || null, running };
  } catch {
    return { online: false, version: null };
  }
}

export async function pullLocalModel(provider, name, onProgress) {
  const res = await fetch(endpoint(provider, '/api/pull'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, stream: true }),
  });
  if (!res.ok) {
    throw new ProviderError('The runtime rejected the model download.', { status: 502, code: 'local_runtime_error' });
  }
  for await (const line of ndjson(res.body)) {
    try {
      const json = JSON.parse(line);
      onProgress?.(json);
    } catch {
      /* ignore malformed line */
    }
  }
  return { ok: true };
}

export async function deleteLocalModel(provider, name) {
  const res = await fetch(endpoint(provider, '/api/delete'), {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) {
    throw new ProviderError('The runtime could not delete that model.', { status: 502, code: 'local_runtime_error' });
  }
  return { ok: true };
}
