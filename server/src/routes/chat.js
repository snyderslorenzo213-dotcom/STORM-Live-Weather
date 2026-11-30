import express from 'express';
import fs from 'node:fs/promises';
import { many, one, q } from '../db.js';
import { uid } from '../crypto.js';
import { AppError, asyncRoute, badRequest, forbidden } from '../errors.js';
import { requireUser } from '../auth.js';
import { getPreferences, MODES } from '../lib/prefs.js';
import { buildSystemPrompt } from '../ai/prompts.js';
import { streamForUser } from '../ai/router.js';
import { availableTools, executeTool } from '../ai/tools.js';
import { recordAudit } from '../lib/search.js';

const router = express.Router();

const MAX_CONTEXT_MESSAGES = 24;
const MAX_TOOL_STEPS = 4;

function titleFrom(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'New conversation';
  return clean.length > 64 ? `${clean.slice(0, 61)}…` : clean;
}

async function loadMemoriesFor(userId, text, prefs, mode) {
  if (!prefs.memoryEnabled || prefs.memoryPaused || mode === 'adult') return [];
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3)
    .slice(0, 6);
  const pinned = await many('select id, kind, title, content, importance from memories where user_id = $1 and pinned order by updated_at desc limit 4', [userId]);
  if (!words.length) return pinned;
  const like = words.map((w) => `%${w}%`);
  const rows = await many(
    `select id, kind, title, content, importance from memories
      where user_id = $1 and (${like.map((_, i) => `title ilike $${i + 2} or content ilike $${i + 2}`).join(' or ')})
      order by importance desc, updated_at desc limit 8`,
    [userId, ...like],
  );
  const seen = new Set();
  return [...pinned, ...rows].filter((m) => (seen.has(m.id) ? false : seen.add(m.id))).slice(0, 10);
}

async function buildAttachmentContext(userId, attachmentIds) {
  if (!Array.isArray(attachmentIds) || !attachmentIds.length) return { files: [], images: [], documentText: '' };
  const files = await many('select * from files where user_id = $1 and id = any($2::text[])', [userId, attachmentIds]);
  const images = [];
  let documentText = '';
  for (const file of files) {
    if (file.kind === 'image') {
      try {
        const buf = await fs.readFile(file.storage_path);
        if (buf.length <= 6 * 1024 * 1024) {
          images.push({ name: file.name, dataUrl: `data:${file.mime};base64,${buf.toString('base64')}` });
        }
      } catch {
        /* skip unreadable */
      }
    } else if (file.extracted_text) {
      const slice = file.extracted_text.slice(0, 8000);
      documentText += `\n\n--- Attached document: ${file.name} ---\n${slice}${file.extracted_text.length > slice.length ? '\n[truncated]' : ''}`;
    }
  }
  return { files, images, documentText: documentText.slice(0, 18000) };
}

router.post(
  '/stream',
  requireUser,
  asyncRoute(async (req, res) => {
    const { conversationId, message, mode: requestedMode, attachmentIds, research, modelOverride } = req.body || {};
    const text = String(message || '').trim();
    const attachmentsIn = Array.isArray(attachmentIds) ? attachmentIds : [];
    if (!text && !attachmentsIn.length) throw badRequest('Type a message or attach a file.');

    const prefs = await getPreferences(req.user.id);
    const mode = MODES.includes(requestedMode) ? requestedMode : prefs.personalityMode;
    if (mode === 'adult' && !prefs.adultEnabled) throw forbidden('Adult mode is not enabled for this account.');

    let conversation;
    if (conversationId) {
      conversation = await one('select * from conversations where id = $1 and user_id = $2', [conversationId, req.user.id]);
      if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found.');
    } else {
      conversation = {
        id: uid(),
        user_id: req.user.id,
        title: titleFrom(text),
        mode,
      };
      await q('insert into conversations (id, user_id, title, mode) values ($1,$2,$3,$4)', [
        conversation.id,
        req.user.id,
        conversation.title,
        mode,
      ]);
    }

    const attachmentContext = await buildAttachmentContext(req.user.id, attachmentsIn);
    const attachmentMeta = attachmentContext.files.map((f) => ({ id: f.id, name: f.name, kind: f.kind, mime: f.mime, size: Number(f.size) }));
    const userMessageId = uid();
    await q(
      `insert into messages (id, conversation_id, user_id, role, content, attachments) values ($1,$2,$3,'user',$4,$5::jsonb)`,
      [userMessageId, conversation.id, req.user.id, text, JSON.stringify(attachmentMeta)],
    );

    const memories = await loadMemoriesFor(req.user.id, text, prefs, mode);
    const tools = availableTools(prefs);

    const history = await many(
      `select role, content, created_at from messages
        where conversation_id = $1 and user_id = $2 and role in ('user','assistant')
        order by created_at desc limit $3`,
      [conversation.id, req.user.id, MAX_CONTEXT_MESSAGES],
    );
    history.reverse();

    const userContent = `${text}${attachmentContext.documentText}`;
    const userMessageContent = attachmentContext.images.length
      ? [
          { type: 'text', text: userContent || 'Please look at the attached image.' },
          ...attachmentContext.images.map((img) => ({ type: 'image_url', image_url: { url: img.dataUrl } })),
        ]
      : userContent;

    // Replace the last (just-inserted) user turn with the enriched version.
    const chatMessages = history.map((m, idx) => {
      const isLast = idx === history.length - 1 && m.role === 'user';
      return { role: m.role, content: isLast ? userMessageContent : m.content };
    });
    if (!chatMessages.length) chatMessages.push({ role: 'user', content: userMessageContent });

    const hasImage = attachmentContext.images.length > 0;
    const task = hasImage ? 'vision' : 'chat';

    res.setHeader('content-type', 'text/event-stream; charset=utf-8');
    res.setHeader('cache-control', 'no-cache, no-transform');
    res.setHeader('connection', 'keep-alive');
    res.setHeader('x-accel-buffering', 'no');
    res.flushHeaders?.();

    const send = (event, data) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    send('meta', { conversationId: conversation.id, userMessageId, mode, task, memoryCount: memories.length });

    const working = [];
    let route = null;
    let allText = '';
    const trace = [];
    let usage = null;

    try {
      let systemPrompt = null;
      for (let step = 0; step < MAX_TOOL_STEPS; step += 1) {
        if (!systemPrompt) {
          systemPrompt = buildSystemPrompt({
            prefs: { ...prefs, personalityMode: mode },
            memories,
            modelInfo: route ? { ...route.provider, model: route.model } : null,
            tools,
            research: !!research,
            attachments: attachmentMeta,
          });
        }
        const messages = [
          { role: 'system', content: systemPrompt },
          ...chatMessages,
          ...working,
        ];
        let stepText = '';
        const toolCalls = [];

        for await (const ev of streamForUser({
          userId: req.user.id,
          task,
          messages,
          tools: tools.length ? tools : undefined,
          temperature: mode === 'creative' ? 0.95 : 0.7,
          override: modelOverride?.providerId ? modelOverride : null,
          signal: controller.signal,
        })) {
          if (ev.type === 'route') {
            route = ev;
            send('route', { provider: ev.provider, model: ev.model, task: ev.task, fallback: ev.fallback });
          } else if (ev.type === 'text') {
            stepText += ev.text;
            allText += ev.text;
            send('delta', { text: ev.text });
          } else if (ev.type === 'tool_call') {
            toolCalls.push(ev);
          } else if (ev.type === 'usage') {
            usage = ev.usage;
            send('usage', ev.usage);
          }
        }

        if (!toolCalls.length) break;

        working.push({
          role: 'assistant',
          content: stepText || '',
          tool_calls: toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: JSON.stringify(tc.arguments || {}) },
          })),
        });

        for (const call of toolCalls) {
          send('tool', { name: call.name, status: 'running' });
          const result = await executeTool({
            name: call.name,
            args: call.arguments || {},
            userId: req.user.id,
            prefs,
          });
          trace.push({ name: call.name, args: call.arguments, ok: result.ok, label: result.label, at: new Date().toISOString() });
          send('tool', { name: call.name, status: result.ok ? 'done' : 'error', label: result.label });
          working.push({
            role: 'tool',
            tool_call_id: call.id,
            name: call.name,
            content: JSON.stringify(result.ok ? result.result : { error: result.error }),
          });
        }
      }

      const assistantId = uid();
      await q(
        `insert into messages (id, conversation_id, user_id, role, content, provider_id, model, tool_trace, tokens)
         values ($1,$2,$3,'assistant',$4,$5,$6,$7::jsonb,$8::jsonb)`,
        [
          assistantId,
          conversation.id,
          req.user.id,
          allText,
          route?.provider?.id || null,
          route?.model || null,
          JSON.stringify(trace),
          JSON.stringify(usage || {}),
        ],
      );
      await q('update conversations set updated_at = now() where id = $1', [conversation.id]);
      send('done', {
        conversationId: conversation.id,
        messageId: assistantId,
        title: conversation.title,
        model: route?.model || null,
        provider: route?.provider || null,
        toolTrace: trace,
        usage,
      });
      res.end();
    } catch (err) {
      if (controller.signal.aborted) {
        // Client went away; persist what was produced so the turn is not lost.
        if (allText) {
          await q(
            `insert into messages (id, conversation_id, user_id, role, content, provider_id, model, tool_trace)
             values ($1,$2,$3,'assistant',$4,$5,$6,$7::jsonb)`,
            [uid(), conversation.id, req.user.id, allText, route?.provider?.id || null, route?.model || null, JSON.stringify(trace)],
          );
        }
        return;
      }
      const code = err.code || 'provider_error';
      if (allText) {
        await q(
          `insert into messages (id, conversation_id, user_id, role, content, provider_id, model, tool_trace)
           values ($1,$2,$3,'assistant',$4,$5,$6,$7::jsonb)`,
          [uid(), conversation.id, req.user.id, allText, route?.provider?.id || null, route?.model || null, JSON.stringify(trace)],
        );
      }
      send('error', { code, message: err.message, detail: err.detail || '' });
      res.end();
    }
  }),
);

router.post(
  '/feedback',
  requireUser,
  asyncRoute(async (req, res) => {
    const { messageId, rating } = req.body || {};
    if (!['up', 'down'].includes(rating)) throw badRequest('Rating must be up or down.');
    const row = await one('select id from messages where id = $1 and user_id = $2', [messageId, req.user.id]);
    if (!row) throw new AppError(404, 'not_found', 'Message not found.');
    await recordAudit(req.user.id, 'message.feedback', { messageId, rating });
    res.json({ ok: true });
  }),
);

export default router;
