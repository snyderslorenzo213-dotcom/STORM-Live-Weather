// AI engine client. By default MELISSA runs on an Ollama server inside the
// same compose stack: no API keys, no developer accounts, no per-request cost.
// If GROQ_API_KEY is present in the environment she uses Groq's hosted models
// instead (much stronger Afrikaans), and falls back to local Ollama without it.

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://ai:11434';
const GROQ_KEY = process.env.GROQ_API_KEY || '';
const GROQ_URL = process.env.GROQ_URL || 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';
const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

// Groq's gpt-oss models accept a reasoning budget; keep it low so spoken
// replies arrive quickly.
const groqExtras = (model) =>
  model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {};

export const usingCloud = Boolean(GROQ_KEY);
export const MODEL = usingCloud ? GROQ_MODEL : process.env.OLLAMA_MODEL || 'qwen2.5:3b';

const groqHeaders = () => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${GROQ_KEY}`,
});

function baseOptions(numPredict, temperature) {
  return {
    temperature,
    top_p: 0.9,
    repeat_penalty: 1.08,
    num_predict: numPredict,
    num_ctx: 4096,
  };
}

export async function aiStatus() {
  if (usingCloud) {
    try {
      const res = await fetch(GROQ_MODELS_URL, {
        headers: { Authorization: `Bearer ${GROQ_KEY}` },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) {
        return {
          ready: false,
          model: MODEL,
          provider: 'groq',
          error: res.status === 401 ? 'Groq key was rejected' : `Groq answered ${res.status}`,
        };
      }
      return { ready: true, model: MODEL, provider: 'groq' };
    } catch {
      return { ready: false, model: MODEL, provider: 'groq', error: 'Groq is unreachable' };
    }
  }
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      return { ready: false, model: MODEL, error: `AI engine answered ${res.status}` };
    }
    const data = await res.json();
    const names = (data.models || []).map((m) => m.name);
    const ready = names.some((n) => n === MODEL || n.split(':')[0] === MODEL.split(':')[0]);
    return { ready, model: MODEL, installed: names };
  } catch {
    return { ready: false, model: MODEL, error: 'AI engine is starting up' };
  }
}

/** Streams tokens from Groq's OpenAI-compatible SSE endpoint. */
async function* streamGroq(messages, opts = {}) {
  const res = await fetch(GROQ_URL, {
    method: 'POST',
    headers: groqHeaders(),
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages,
      stream: true,
      temperature: opts.temperature ?? 0.7,
      top_p: 0.9,
      max_tokens: opts.numPredict ?? 220,
      ...groqExtras(GROQ_MODEL),
    }),
    signal: opts.signal,
  });

  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    throw new Error(`AI engine error (${res.status}) ${detail.slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });

    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') return;
      if (!payload) continue;

      let obj;
      try {
        obj = JSON.parse(payload);
      } catch {
        continue;
      }
      if (obj.error) throw new Error(obj.error.message || 'AI engine error');
      const token = obj.choices?.[0]?.delta?.content;
      if (token) yield token;
    }
  }
}

/** Streams assistant text tokens from the local model. */
export async function* streamChat(messages, opts = {}) {
  if (usingCloud) {
    yield* streamGroq(messages, opts);
    return;
  }
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages,
      stream: true,
      keep_alive: '30m',
      options: baseOptions(opts.numPredict ?? 220, opts.temperature ?? 0.7),
    }),
    signal: opts.signal,
  });

  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    throw new Error(`AI engine error (${res.status}) ${detail.slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });

    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;

      let obj;
      try {
        obj = JSON.parse(line);
      } catch {
        continue;
      }
      if (obj.error) throw new Error(obj.error);
      const token = obj.message?.content;
      if (token) yield token;
      if (obj.done) return;
    }
  }
}

/** One-shot completion, used for planning, suggestions and memory extraction. */
export async function complete(messages, opts = {}) {
  const {
    numPredict = 220,
    temperature = 0.4,
    timeout = 45000,
    format,
  } = opts;

  if (usingCloud) {
    // `format` is Ollama-only; Groq follows the JSON wording in the prompt.
    const res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: groqHeaders(),
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages,
        stream: false,
        temperature,
        max_tokens: numPredict,
        ...groqExtras(GROQ_MODEL),
      }),
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) throw new Error(`AI engine error (${res.status})`);
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() ?? '';
  }

  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages,
      stream: false,
      keep_alive: '30m',
      ...(format ? { format } : {}),
      options: baseOptions(numPredict, temperature),
    }),
    signal: AbortSignal.timeout(timeout),
  });

  if (!res.ok) throw new Error(`AI engine error (${res.status})`);
  const data = await res.json();
  return data.message?.content?.trim() ?? '';
}
