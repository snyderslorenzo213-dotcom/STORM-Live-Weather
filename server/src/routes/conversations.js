import express from 'express';
import { many, one, q } from '../db.js';
import { uid } from '../crypto.js';
import { asyncRoute, notFound } from '../errors.js';
import { requireUser } from '../auth.js';
import { MODES } from '../lib/prefs.js';

const router = express.Router();

router.get(
  '/',
  requireUser,
  asyncRoute(async (req, res) => {
    const search = String(req.query.search || '').trim();
    const archived = req.query.archived === '1';
    const rows = await many(
      `select c.*, (select count(*) from messages m where m.conversation_id = c.id)::int as message_count
         from conversations c
        where c.user_id = $1 and c.archived = $2
          and ($3 = '' or c.title ilike '%' || $3 || '%')
        order by c.pinned desc, c.updated_at desc limit 200`,
      [req.user.id, archived, search],
    );
    res.json({ conversations: rows });
  }),
);

router.post(
  '/',
  requireUser,
  asyncRoute(async (req, res) => {
    const id = uid();
    const mode = MODES.includes(req.body?.mode) ? req.body.mode : 'companion';
    await q('insert into conversations (id, user_id, title, mode) values ($1,$2,$3,$4)', [
      id,
      req.user.id,
      String(req.body?.title || 'New conversation').slice(0, 140),
      mode,
    ]);
    const row = await one('select * from conversations where id = $1', [id]);
    res.status(201).json({ conversation: row });
  }),
);

router.get(
  '/:id',
  requireUser,
  asyncRoute(async (req, res) => {
    const conversation = await one('select * from conversations where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    if (!conversation) throw notFound('Conversation not found.');
    const messages = await many(
      `select id, role, content, model, attachments, tool_trace, tokens, created_at
         from messages where conversation_id = $1 and user_id = $2 order by created_at asc`,
      [conversation.id, req.user.id],
    );
    res.json({ conversation, messages });
  }),
);

router.patch(
  '/:id',
  requireUser,
  asyncRoute(async (req, res) => {
    const conversation = await one('select * from conversations where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    if (!conversation) throw notFound('Conversation not found.');
    const { title, pinned, archived, mode } = req.body || {};
    await q(
      `update conversations set
         title = coalesce($1, title), pinned = coalesce($2, pinned), archived = coalesce($3, archived),
         mode = coalesce($4, mode), updated_at = now()
       where id = $5 and user_id = $6`,
      [
        title !== undefined ? String(title).slice(0, 140) : null,
        pinned === undefined ? null : !!pinned,
        archived === undefined ? null : !!archived,
        mode && MODES.includes(mode) ? mode : null,
        conversation.id,
        req.user.id,
      ],
    );
    res.json({ conversation: await one('select * from conversations where id = $1', [conversation.id]) });
  }),
);

router.delete(
  '/:id',
  requireUser,
  asyncRoute(async (req, res) => {
    await q('delete from conversations where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    res.json({ ok: true });
  }),
);

router.get(
  '/:id/export',
  requireUser,
  asyncRoute(async (req, res) => {
    const conversation = await one('select * from conversations where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    if (!conversation) throw notFound('Conversation not found.');
    const messages = await many('select * from messages where conversation_id = $1 order by created_at asc', [conversation.id]);
    const lines = [
      `# ${conversation.title}`,
      `Exported from EVA · ${new Date().toISOString()}`,
      `Mode: ${conversation.mode}`,
      '',
      ...messages.map((m) => `**${m.role === 'assistant' ? 'EVA' : 'You'}** (${new Date(m.created_at).toLocaleString()}):\n\n${m.content}\n`),
    ];
    res.setHeader('content-type', 'text/markdown; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="eva-conversation-${conversation.id}.md"`);
    res.send(lines.join('\n'));
  }),
);

export default router;
