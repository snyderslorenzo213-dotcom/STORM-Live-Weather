import { ProviderError, providerErrorFrom, sseEvents } from './base.js';

function endpoint(provider, suffix) {
  const base = String(provider.base_url || '').replace(/\/+$/, '');
  return `${base}${suffix}`;
}

function toOpenAiMessages(messages) {
  return messages.map((m) => {
    if (m.role === 'tool') {
      return { role: 'tool', tool_call_id: m.tool_call_id, content: String(m.content ?? '') };
    }
    if (m.role === 'assistant' && m.tool_calls) {
      return { role: 'assistant', content: m.content || null, tool_calls: m.tool_calls };
    }
    if (Array.isArray(m.content)) return { role: m.role, content: m.content };
    return { role: m.role, content: String(m.content ?? '') };
  });
}

/** Stream a chat completion from any OpenAI-compatible endpoint. */
export async function* streamOpenAI({ provider, model, messages, tools, temperature = 0.7, maxTokens = 1600, signal }) {
  const res = await fetch(endpoint(provider, '/chat/completions'), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${provider.api_key || 'none'}`,
    },
    body: JSON.stringify({
      model,
      messages: toOpenAiMessages(messages),
      stream: true,
      temperature,
      max_tokens: maxTokens,
      ...(tools && tools.length ? { tools, tool_choice: 'auto' } : {}),
    }),
    signal,
  });
  if (!res.ok) throw providerErrorFrom(res.status, await res.text());

  const calls = new Map();
  let finishReason = null;
  let usage = null;

  for await (const ev of sseEvents(res.body)) {
    if (ev.data === '[DONE]') break;
    let json;
    try {
      json = JSON.parse(ev.data);
    } catch {
      continue;
    }
    if (json.usage) usage = json.usage;
    const choice = json.choices?.[0];
    if (!choice) continue;
    const delta = choice.delta || {};
    if (typeof delta.content === 'string' && delta.content) yield { type: 'text', text: delta.content };
    if (Array.isArray(delta.tool_calls)) {
      for (const tc of delta.tool_calls) {
        const idx = tc.index ?? 0;
        const current = calls.get(idx) || { id: '', name: '', arguments: '' };
        if (tc.id) current.id = tc.id;
        if (tc.function?.name) current.name += tc.function.name;
        if (tc.function?.arguments) current.arguments += tc.function.arguments;
        calls.set(idx, current);
      }
    }
    if (choice.finish_reason) finishReason = choice.finish_reason;
  }

  for (const call of calls.values()) {
    if (!call.name) continue;
    let args = {};
    try {
      args = call.arguments ? JSON.parse(call.arguments) : {};
    } catch {
      args = {};
    }
    yield { type: 'tool_call', id: call.id || `call_${Math.random().toString(36).slice(2)}`, name: call.name, arguments: args };
  }
  if (usage) yield { type: 'usage', usage };
  yield { type: 'done', finishReason };
}

/** Probe a provider and list models where the API supports it. */
export async function probeOpenAI(provider) {
  const res = await fetch(endpoint(provider, '/models'), {
    headers: { authorization: `Bearer ${provider.api_key || 'none'}` },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw providerErrorFrom(res.status, await res.text());
  const json = await res.json();
  const models = (json.data || []).map((m) => m.id).filter(Boolean).slice(0, 200);
  return { ok: true, models };
}

export { ProviderError };
