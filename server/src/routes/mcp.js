import express from 'express';
import { many, one, q } from '../db.js';
import { decryptJson, encryptJson, maskSecret, uid } from '../crypto.js';
import { asyncRoute, badRequest, notFound } from '../errors.js';
import { requireUser } from '../auth.js';
import { getPreferences } from '../lib/prefs.js';
import { mcpCallTool, mcpListTools } from '../lib/mcp.js';
import { consumeApproval, createApproval } from '../lib/approvals.js';
import { recordAudit } from '../lib/search.js';

const router = express.Router();

function publicServer(row) {
  const headers = decryptJson(row.headers_enc) || {};
  const preview = Object.fromEntries(Object.keys(headers).map((k) => [k, maskSecret(headers[k])]));
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    enabled: row.enabled,
    headerPreview: preview,
    lastStatus: row.last_status,
    createdAt: row.created_at,
  };
}

router.get(
  '/',
  requireUser,
  asyncRoute(async (req, res) => {
    const rows = await many('select * from mcp_servers where user_id = $1 order by created_at asc', [req.user.id]);
    res.json({ servers: rows.map(publicServer) });
  }),
);

router.post(
  '/',
  requireUser,
  asyncRoute(async (req, res) => {
    const { name, url, headers } = req.body || {};
    if (!String(name || '').trim()) throw badRequest('Give the server a name.');
    let parsed;
    try {
      parsed = new URL(String(url));
    } catch {
      throw badRequest('Enter a valid MCP server URL.');
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) throw badRequest('MCP servers must use http(s).');
    const id = uid();
    const cleanHeaders = headers && typeof headers === 'object' ? Object.fromEntries(Object.entries(headers).filter(([, v]) => v)) : {};
    await q('insert into mcp_servers (id, user_id, name, url, headers_enc) values ($1,$2,$3,$4,$5)', [
      id,
      req.user.id,
      String(name).slice(0, 80),
      parsed.toString(),
      Object.keys(cleanHeaders).length ? encryptJson(cleanHeaders) : null,
    ]);
    const row = await one('select * from mcp_servers where id = $1', [id]);
    res.status(201).json({ server: publicServer(row) });
  }),
);

router.delete(
  '/:id',
  requireUser,
  asyncRoute(async (req, res) => {
    await q('delete from mcp_servers where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    res.json({ ok: true });
  }),
);

async function loadServer(userId, id) {
  const row = await one('select * from mcp_servers where id = $1 and user_id = $2', [userId, id]);
  if (!row) throw notFound('MCP server not found.');
  return { row, headers: decryptJson(row.headers_enc) || {} };
}

router.post(
  '/:id/test',
  requireUser,
  asyncRoute(async (req, res) => {
    const { row, headers } = await loadServer(req.user.id, req.params.id);
    try {
      const { tools, serverInfo } = await mcpListTools(row.url, headers);
      await q('update mcp_servers set last_status = $1::jsonb where id = $2', [
        JSON.stringify({ ok: true, at: new Date().toISOString(), tools: tools.map((t) => t.name), serverInfo }),
        row.id,
      ]);
      res.json({ ok: true, tools, serverInfo });
    } catch (err) {
      await q('update mcp_servers set last_status = $1::jsonb where id = $2', [
        JSON.stringify({ ok: false, at: new Date().toISOString(), error: err.message }),
        row.id,
      ]);
      res.status(502).json({ ok: false, error: err.message });
    }
  }),
);

router.get(
  '/:id/tools',
  requireUser,
  asyncRoute(async (req, res) => {
    const { row, headers } = await loadServer(req.user.id, req.params.id);
    const { tools } = await mcpListTools(row.url, headers);
    res.json({ tools });
  }),
);

router.post(
  '/:id/call',
  requireUser,
  asyncRoute(async (req, res) => {
    const { row, headers } = await loadServer(req.user.id, req.params.id);
    const { tool, args, approvalId } = req.body || {};
    if (!tool) throw badRequest('Choose an MCP tool to call.');
    const prefs = await getPreferences(req.user.id);
    if (prefs.privacy.requireApprovalSensitive && !approvalId) {
      const actionId = await createApproval(req.user.id, 'mcp_tool', `Call MCP tool ${tool}`, {
        serverId: row.id,
        tool,
      });
      res.status(428).json({ code: 'approval_required', actionId, message: 'Approve this external tool call to continue.' });
      return;
    }
    if (approvalId) {
      await consumeApproval(req.user.id, approvalId, { kind: 'mcp_tool', match: { serverId: row.id, tool } });
    }
    const result = await mcpCallTool(row.url, headers, tool, args || {});
    await recordAudit(req.user.id, 'mcp.tool_called', { serverId: row.id, tool });
    res.json({ ok: true, result, untrusted: true });
  }),
);

export default router;
