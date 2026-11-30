/**
 * Minimal MCP (Model Context Protocol) client over streamable HTTP.
 * Supports initialize, tools/list and tools/call with session ids.
 */
export class McpError extends Error {
  constructor(message, detail = '') {
    super(message);
    this.status = 502;
    this.code = 'mcp_error';
    this.detail = detail;
  }
}

let rpcId = 1;

async function postJson(url, body, headers, sessionId) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    throw new McpError(`The MCP server returned HTTP ${res.status}.`, (await res.text()).slice(0, 400));
  }
  const newSession = res.headers.get('mcp-session-id') || sessionId;
  const type = res.headers.get('content-type') || '';
  if (type.includes('text/event-stream')) {
    const text = await res.text();
    const records = text
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => {
        try {
          return JSON.parse(l.slice(5).trim());
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    const match = records.find((r) => r.id === body.id) || records[records.length - 1];
    if (!match) throw new McpError('The MCP server sent no response.');
    return { json: match, sessionId: newSession };
  }
  return { json: await res.json(), sessionId: newSession };
}

async function call(url, headers, method, params, sessionId) {
  const { json, sessionId: nextSession } = await postJson(
    url,
    { jsonrpc: '2.0', id: rpcId++, method, params },
    headers,
    sessionId,
  );
  if (json.error) throw new McpError(json.error.message || 'MCP error', JSON.stringify(json.error));
  return { result: json.result, sessionId: nextSession };
}

export async function mcpInitialize(url, headers) {
  const { result, sessionId } = await call(
    url,
    headers,
    'initialize',
    {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      clientInfo: { name: 'eva-companion', version: '1.0.0' },
    },
    null,
  );
  return { serverInfo: result?.serverInfo || null, capabilities: result?.capabilities || null, sessionId };
}

export async function mcpListTools(url, headers) {
  const { sessionId } = await mcpInitialize(url, headers);
  const { result } = await call(url, headers, 'tools/list', {}, sessionId);
  return { tools: result?.tools || [], sessionId };
}

export async function mcpCallTool(url, headers, name, args) {
  const { sessionId } = await mcpInitialize(url, headers);
  const { result } = await call(url, headers, 'tools/call', { name, arguments: args || {} }, sessionId);
  return result;
}
