import { providerErrorFrom, sseEvents } from './base.js';

function endpoint(provider) {
  const base = String(provider.base_url || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
  return `${base}/messages`;
}

function toAnthropic(messages) {
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => (typeof m.content === 'string' ? m.content : ''))
    .join('\n\n');
  const turns = [];
  for (const m of messages) {
    if (m.role === 'system' || m.role === 'tool') continue;
    if (!m.content) continue;
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    const content = Array.isArray(m.content)
      ? m.content
      : [{ type: 'text', text: String(m.content) }];
    const last = turns[turns.length - 1];
    if (last && last.role === role) last.content.push(...content);
    else turns.push({ role, content: [...content] });
  }
  return { system, messages: turns };
}

/**
 * Stream from the Anthropic Messages API.
 * Tool calling is intentionally not wired for Anthropic: EVA runs tools through
 * OpenAI-compatible or local providers. The app states this in Settings.
 */
export async function* streamAnthropic({ provider, model, messages, temperature = 0.7, maxTokens = 1600, signal }) {
  const { system, messages: turns } = toAnthropic(messages);
  const res = await fetch(endpoint(provider), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': provider.api_key || '',
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      temperature,
      system: system || undefined,
      messages: turns,
      stream: true,
    }),
    signal,
  });
  if (!res.ok) throw providerErrorFrom(res.status, await res.text());

  for await (const ev of sseEvents(res.body)) {
    let json;
    try {
      json = JSON.parse(ev.data);
    } catch {
      continue;
    }
    if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta' && json.delta.text) {
      yield { type: 'text', text: json.delta.text };
    }
    if (json.type === 'message_delta' && json.usage) yield { type: 'usage', usage: json.usage };
    if (json.type === 'message_stop') yield { type: 'done', finishReason: 'stop' };
    if (json.type === 'error') throw providerErrorFrom(502, JSON.stringify(json.error || json));
  }
}

export async function probeAnthropic(provider) {
  const base = String(provider.base_url || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
  const res = await fetch(`${base}/models`, {
    headers: { 'x-api-key': provider.api_key || '', 'anthropic-version': '2023-06-01' },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw providerErrorFrom(res.status, await res.text());
  const json = await res.json();
  return { ok: true, models: (json.data || []).map((m) => m.id).filter(Boolean) };
}
