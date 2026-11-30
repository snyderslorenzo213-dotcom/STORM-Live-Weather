export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message || 'Request failed');
    this.status = status;
    this.code = code || 'request_failed';
    this.extra = extra;
  }
}

async function request(path, { method = 'GET', body, signal, form } = {}) {
  const headers = { 'x-eva-client': 'web' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      credentials: 'include',
      body: form || (body !== undefined ? JSON.stringify(body) : undefined),
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0, 'network_error', 'Cannot reach EVA’s backend. Check that the service is running.');
  }
  const type = res.headers.get('content-type') || '';
  if (!res.ok) {
    let payload = null;
    try {
      payload = await res.json();
    } catch {
      /* non-json error */
    }
    const err = payload?.error || payload || {};
    throw new ApiError(res.status, err.code || payload?.code, err.message || payload?.message || `Request failed (${res.status})`, {
      ...err,
      ...(payload?.actionId ? { actionId: payload.actionId } : {}),
    });
  }
  if (type.includes('application/json')) return res.json();
  return res;
}

export const api = {
  get: (path, opts) => request(path, { ...opts, method: 'GET' }),
  post: (path, body, opts) => request(path, { ...opts, method: 'POST', body }),
  patch: (path, body, opts) => request(path, { ...opts, method: 'PATCH', body }),
  put: (path, body, opts) => request(path, { ...opts, method: 'PUT', body }),
  del: (path, body, opts) => request(path, { ...opts, method: 'DELETE', body }),
  upload: (path, file) => {
    const form = new FormData();
    form.append('file', file);
    return request(path, { method: 'POST', form });
  },
  async blob(path, body) {
    const res = await request(path, { method: 'POST', body });
    return res.blob();
  },
  /** POST an SSE endpoint and invoke onEvent(event, data) for each frame. */
  async stream(path, body, { onEvent, signal } = {}) {
    const res = await fetch(`/api${path}`, {
      method: 'POST',
      headers: { 'x-eva-client': 'web', 'content-type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) {
      let payload = null;
      try {
        payload = await res.json();
      } catch {
        /* ignore */
      }
      const err = payload?.error || payload || {};
      throw new ApiError(res.status, err.code || payload?.code, err.message || `Request failed (${res.status})`);
    }
    const reader = res.body.getReader();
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
        if (!data.length) continue;
        let parsed;
        try {
          parsed = JSON.parse(data.join('\n'));
        } catch {
          parsed = data.join('\n');
        }
        onEvent?.(event, parsed);
      }
    }
  },
};
