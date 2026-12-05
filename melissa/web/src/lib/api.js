const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? JSON_HEADERS : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      /* keep the generic message */
    }
    throw new Error(message);
  }

  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  bootstrap: () => request('/api/bootstrap'),
  aiStatus: () => request('/api/ai/status'),

  updateSettings: (patch) => request('/api/settings', { method: 'PATCH', body: patch }),

  conversations: {
    list: () => request('/api/conversations'),
    create: (title) => request('/api/conversations', { method: 'POST', body: { title } }),
    rename: (id, title) => request(`/api/conversations/${id}`, { method: 'PATCH', body: { title } }),
    remove: (id) => request(`/api/conversations/${id}`, { method: 'DELETE' }),
    messages: (id) => request(`/api/conversations/${id}/messages`),
  },

  memories: {
    list: () => request('/api/memories'),
    create: (text, category) => request('/api/memories', { method: 'POST', body: { text, category } }),
    update: (id, patch) => request(`/api/memories/${id}`, { method: 'PATCH', body: patch }),
    remove: (id) => request(`/api/memories/${id}`, { method: 'DELETE' }),
  },

  tasks: {
    create: (payload) => request('/api/tasks', { method: 'POST', body: payload }),
    update: (id, patch) => request(`/api/tasks/${id}`, { method: 'PATCH', body: patch }),
    remove: (id) => request(`/api/tasks/${id}`, { method: 'DELETE' }),
  },

  notes: {
    create: (payload) => request('/api/notes', { method: 'POST', body: payload }),
    update: (id, patch) => request(`/api/notes/${id}`, { method: 'PATCH', body: patch }),
    remove: (id) => request(`/api/notes/${id}`, { method: 'DELETE' }),
  },

  reminders: {
    create: (payload) => request('/api/reminders', { method: 'POST', body: payload }),
    update: (id, patch) => request(`/api/reminders/${id}`, { method: 'PATCH', body: patch }),
    remove: (id) => request(`/api/reminders/${id}`, { method: 'DELETE' }),
    due: () => request('/api/reminders/due'),
  },

  plan: (refresh = false) => request(`/api/plan${refresh ? '?refresh=1' : ''}`),
  suggestions: (refresh = false) => request(`/api/suggestions${refresh ? '?refresh=1' : ''}`),
  exportData: () => request('/api/export'),
  importData: (data) => request('/api/import', { method: 'POST', body: data }),
  wipe: (what) => request('/api/wipe', { method: 'POST', body: { what } }),
};

/**
 * Streams a reply from Melissa over SSE.
 * Returns when the stream ends.
 */
export async function streamChat({
  conversationId,
  text,
  onStart,
  onToken,
  onDone,
  onError,
  signal,
}) {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ conversationId, text }),
    signal,
  });

  if (!res.ok || !res.body) {
    let message = 'Melissa could not answer just now.';
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      /* keep the generic message */
    }
    throw new Error(message);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary;
    while ((boundary = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);

      for (const line of chunk.split('\n')) {
        if (!line.startsWith('data: ')) continue;
        let event;
        try {
          event = JSON.parse(line.slice(6));
        } catch {
          continue;
        }
        if (event.type === 'start') onStart?.(event);
        else if (event.type === 'token') onToken?.(event.text);
        else if (event.type === 'done') onDone?.(event);
        else if (event.type === 'error') onError?.(event.error);
      }
    }
  }
}
