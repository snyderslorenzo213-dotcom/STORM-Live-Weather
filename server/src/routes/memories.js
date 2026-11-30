import express from 'express';
import { many, one, q } from '../db.js';
import { uid } from '../crypto.js';
import { AppError, asyncRoute, badRequest, notFound } from '../errors.js';
import { requireUser } from '../auth.js';
import { getPreferences } from '../lib/prefs.js';
import { completeForUser } from '../ai/router.js';
import { memoryExtractionPrompt } from '../ai/prompts.js';
import { recordAudit } from '../lib/search.js';

const router = express.Router();

const KINDS = ['fact', 'preference', 'project', 'decision', 'person', 'routine'];

router.get(
  '/',
  requireUser,
  asyncRoute(async (req, res) => {
    const search = String(req.query.search || '').trim();
    const kind = String(req.query.kind || '').trim();
    const rows = await many(
      `select * from memories where user_id = $1
         and ($2 = '' or kind = $2)
         and ($3 = '' or title ilike '%' || $3 || '%' or content ilike '%' || $3 || '%')
       order by pinned desc, importance desc, updated_at desc limit 300`,
      [req.user.id, kind, search],
    );
    const prefs = await getPreferences(req.user.id);
    res.json({ memories: rows, memoryEnabled: prefs.memoryEnabled, memoryPaused: prefs.memoryPaused });
  }),
);

router.get(
  '/stats',
  requireUser,
  asyncRoute(async (req, res) => {
    const rows = await many('select kind, count(*)::int as count from memories where user_id = $1 group by kind', [req.user.id]);
    const total = rows.reduce((sum, r) => sum + r.count, 0);
    const prefs = await getPreferences(req.user.id);
    res.json({ total, byKind: Object.fromEntries(rows.map((r) => [r.kind, r.count])), memoryEnabled: prefs.memoryEnabled, memoryPaused: prefs.memoryPaused });
  }),
);

router.post(
  '/',
  requireUser,
  asyncRoute(async (req, res) => {
    const prefs = await getPreferences(req.user.id);
    if (!prefs.memoryEnabled) throw new AppError(403, 'memory_disabled', 'Memory is disabled in your privacy settings.');
    const { kind, title, content, importance, pinned } = req.body || {};
    if (!String(title || '').trim() || !String(content || '').trim()) throw badRequest('A memory needs a title and content.');
    const id = uid();
    await q(
      `insert into memories (id, user_id, kind, title, content, importance, pinned)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [
        id,
        req.user.id,
        KINDS.includes(kind) ? kind : 'fact',
        String(title).slice(0, 140),
        String(content).slice(0, 4000),
        Math.min(5, Math.max(1, Number(importance) || 2)),
        !!pinned,
      ],
    );
    await recordAudit(req.user.id, 'memory.created', { id, kind });
    res.status(201).json({ memory: await one('select * from memories where id = $1', [id]) });
  }),
);

router.patch(
  '/:id',
  requireUser,
  asyncRoute(async (req, res) => {
    const existing = await one('select * from memories where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    if (!existing) throw notFound('Memory not found.');
    const { kind, title, content, importance, pinned } = req.body || {};
    await q(
      `update memories set kind = $1, title = $2, content = $3, importance = $4, pinned = $5, updated_at = now()
        where id = $6 and user_id = $7`,
      [
        kind && KINDS.includes(kind) ? kind : existing.kind,
        title !== undefined ? String(title).slice(0, 140) : existing.title,
        content !== undefined ? String(content).slice(0, 4000) : existing.content,
        importance !== undefined ? Math.min(5, Math.max(1, Number(importance) || 2)) : existing.importance,
        pinned !== undefined ? !!pinned : existing.pinned,
        existing.id,
        req.user.id,
      ],
    );
    res.json({ memory: await one('select * from memories where id = $1', [existing.id]) });
  }),
);

router.delete(
  '/:id',
  requireUser,
  asyncRoute(async (req, res) => {
    await q('delete from memories where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    await recordAudit(req.user.id, 'memory.deleted', { id: req.params.id });
    res.json({ ok: true });
  }),
);

router.post(
  '/summarise',
  requireUser,
  asyncRoute(async (req, res) => {
    const prefs = await getPreferences(req.user.id);
    if (!prefs.memoryEnabled || prefs.memoryPaused) {
      throw new AppError(403, 'memory_disabled', 'Memory collection is paused. Enable it in Privacy settings first.');
    }
    const { conversationId } = req.body || {};
    const conversation = await one('select * from conversations where id = $1 and user_id = $2', [conversationId, req.user.id]);
    if (!conversation) throw notFound('Conversation not found.');
    if (conversation.mode === 'adult' && !prefs.privacy.saveAdultConversations) {
      throw new AppError(403, 'adult_memory_blocked', 'Adult conversations are excluded from memory by your privacy settings.');
    }
    const messages = await many(
      `select role, content from messages where conversation_id = $1 and user_id = $2 order by created_at asc limit 60`,
      [conversation.id, req.user.id],
    );
    if (!messages.length) throw badRequest('This conversation has nothing to summarise yet.');
    const transcript = messages.map((m) => `${m.role === 'assistant' ? 'EVA' : 'User'}: ${m.content}`).join('\n').slice(0, 24000);
    const { text, route } = await completeForUser({
      userId: req.user.id,
      task: 'summarisation',
      temperature: 0.2,
      maxTokens: 900,
      messages: [
        { role: 'system', content: memoryExtractionPrompt() },
        { role: 'user', content: transcript },
      ],
    });
    const start = text.indexOf('[');
    const end = text.lastIndexOf(']');
    let items = [];
    try {
      items = start >= 0 && end > start ? JSON.parse(text.slice(start, end + 1)) : [];
    } catch {
      items = [];
    }
    const created = [];
    for (const item of Array.isArray(items) ? items.slice(0, 12) : []) {
      if (!item?.title || !item?.content) continue;
      const id = uid();
      await q(
        `insert into memories (id, user_id, kind, title, content, importance, source_conversation_id)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [
          id,
          req.user.id,
          KINDS.includes(item.kind) ? item.kind : 'fact',
          String(item.title).slice(0, 140),
          String(item.content).slice(0, 2000),
          Math.min(5, Math.max(1, Number(item.importance) || 2)),
          conversation.id,
        ],
      );
      created.push({ id, ...item });
    }
    await recordAudit(req.user.id, 'memory.summarised', { conversationId: conversation.id, count: created.length, model: route?.model });
    res.json({ created, count: created.length, model: route?.model || null });
  }),
);

export default router;
