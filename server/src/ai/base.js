export class ProviderError extends Error {
  constructor(message, { status = 502, detail = '', code = 'provider_error' } = {}) {
    super(message);
    this.status = status;
    this.detail = detail;
    this.code = code;
  }
}

export function providerErrorFrom(status, body) {
  let detail = String(body || '').slice(0, 600);
  try {
    const json = JSON.parse(body);
    detail = json?.error?.message || json?.message || detail;
  } catch {
    /* keep raw */
  }
  const message =
    status === 401 || status === 403
      ? 'The AI provider rejected the credentials. Check the API key in Settings → Providers.'
      : status === 429
        ? 'The AI provider is rate limiting requests. Try again in a moment.'
        : `The AI provider returned an error (${status}).`;
  return new ProviderError(message, { status: 502, detail, code: status === 401 ? 'provider_auth' : 'provider_error' });
}

/** Parse an SSE stream into {event, data} records. */
export async function* sseEvents(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const raw = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      let event = 'message';
      const data = [];
      for (const line of raw.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).trim());
      }
      if (data.length) yield { event, data: data.join('\n') };
    }
  }
}

/** Parse a newline-delimited JSON stream (Ollama). */
export async function* ndjson(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (line) yield line;
    }
  }
  if (buffer.trim()) yield buffer.trim();
}
