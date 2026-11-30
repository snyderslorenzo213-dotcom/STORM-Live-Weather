import { many, q } from '../db.js';
import { uid } from '../crypto.js';
import { safeFetch } from './http.js';

/**
 * Web search behind a small provider interface. Only providers the user has
 * configured are used — EVA never claims to have searched without one.
 */
export async function searchConfigured(userId) {
  const rows = await many('select kind, enabled, config_enc from integrations where user_id = $1 and kind in ($2,$3)', [
    userId,
    'brave',
    'tavily',
  ]);
  return rows.filter((r) => r.enabled).map((r) => r.kind);
}

async function braveSearch(apiKey, query, count) {
  const res = await safeFetch(
    `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${count}`,
    { headers: { accept: 'application/json', 'x-subscription-token': apiKey } },
  );
  if (!res.ok) throw new Error(`Brave Search returned ${res.status}.`);
  const json = await res.json();
  return (json.web?.results || []).map((r) => ({
    title: r.title,
    url: r.url,
    snippet: (r.description || '').replace(/<[^>]+>/g, ''),
    source: 'brave',
  }));
}

async function tavilySearch(apiKey, query, count) {
  const res = await safeFetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ query, max_results: count, search_depth: 'basic' }),
  });
  if (!res.ok) throw new Error(`Tavily returned ${res.status}.`);
  const json = await res.json();
  return (json.results || []).map((r) => ({
    title: r.title,
    url: r.url,
    snippet: r.content || '',
    source: 'tavily',
  }));
}

/** Run a search using the first configured provider. Throws 409 if none. */
export async function webSearch(userId, query, { count = 6, configFor } = {}) {
  const rows = await many('select kind, config_enc from integrations where user_id = $1 and kind in ($2,$3) and enabled = true', [
    userId,
    'brave',
    'tavily',
  ]);
  if (!rows.length) {
    throw Object.assign(new Error('No search provider is configured. Add a Brave or Tavily key in Settings → Providers → Research.'), {
      status: 409,
      code: 'no_search_provider',
    });
  }
  const errors = [];
  for (const row of rows) {
    const config = configFor ? configFor(row.config_enc) : null;
    const key = config?.apiKey;
    if (!key) continue;
    try {
      const results = row.kind === 'brave' ? await braveSearch(key, query, count) : await tavilySearch(key, query, count);
      return { provider: row.kind, results };
    } catch (err) {
      errors.push(`${row.kind}: ${err.message}`);
    }
  }
  throw Object.assign(new Error(`Search failed (${errors.join('; ') || 'no key'}).`), { status: 502, code: 'search_failed' });
}

export async function recordAudit(userId, event, detail = {}) {
  await q('insert into audit_log (id, user_id, event, detail) values ($1,$2,$3,$4::jsonb)', [
    uid(),
    userId,
    event,
    JSON.stringify(detail),
  ]);
}
