import express from 'express';
import { initDb, getSettings, saveSettings, getMeta, setMeta, q } from './db.js';
import { aiStatus, streamChat, complete } from './ai.js';
import { buildSystemPrompt, greeting, nowContext, detectLanguage } from './prompt.js';
import { parseReminder, describeDue } from './reminders.js';
import { detectExplicitMemory, addMemory, extractMemories, normalise } from './memory.js';
import { createAfrikaansFixer } from './language.js';

const app = express();
const PORT = Number(process.env.PORT || 4000);
const TZ = 'Africa/Johannesburg';

app.use(express.json({ limit: '4mb' }));

const todayKey = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());

function titleFrom(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'New conversation';
  return clean.length > 48 ? `${clean.slice(0, 47)}…` : clean;
}

function friendlyAiError(error) {
  const message = String(error?.message || error);
  if (/ECONNREFUSED|fetch failed|socket|starting up/i.test(message)) {
    return "My AI engine is still waking up. Give it a moment, then try again.";
  }
  if (/model|not found/i.test(message)) {
    return "My language model isn't ready yet. It's still loading — try again in a moment.";
  }
  if (/aborted|AbortError/i.test(message)) return 'That reply was cancelled.';
  return "Something went wrong on my side. Let's try that again.";
}

/* ------------------------------------------------------------------ */
/* Health & bootstrap                                                  */
/* ------------------------------------------------------------------ */

app.get('/api/health', async (_req, res) => {
  try {
    await q('select 1');
    res.json({ ok: true, time: new Date().toISOString() });
  } catch (error) {
    res.status(503).json({ ok: false, error: 'database unavailable' });
  }
});

app.get('/api/ai/status', async (_req, res) => {
  res.json(await aiStatus());
});

app.get('/api/bootstrap', async (_req, res, next) => {
  try {
    const settings = await getSettings();
    const [conversations, memories, tasks, reminders, notes, ai] = await Promise.all([
      q(`select c.*, (select count(*) from messages m where m.conversation_id = c.id)::int as message_count
           from conversations c order by c.updated_at desc limit 60`),
      q('select * from memories order by pinned desc, created_at desc'),
      q('select * from tasks order by done asc, coalesce(due_at, created_at) asc'),
      q(`select * from reminders where done = false order by due_at asc`),
      q('select * from notes order by updated_at desc'),
      aiStatus(),
    ]);

    res.json({
      settings,
      greeting: greeting(settings),
      conversations: conversations.rows,
      memories: memories.rows,
      tasks: tasks.rows,
      reminders: reminders.rows,
      notes: notes.rows,
      ai,
      now: nowContext(),
    });
  } catch (error) {
    next(error);
  }
});

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

app.get('/api/settings', async (_req, res, next) => {
  try {
    res.json(await getSettings());
  } catch (error) {
    next(error);
  }
});

app.patch('/api/settings', async (req, res, next) => {
  try {
    const allowed = [
      'onboarded',
      'ownerName',
      'city',
      'businessName',
      'businessTagline',
      'businessHours',
      'language',
      'warmth',
      'playfulness',
      'directness',
      'formality',
      'brevity',
      'personaNotes',
      'accent',
      'voiceEnabled',
      'autoSpeak',
      'voiceName',
      'rate',
      'pitch',
      'memoryEnabled',
      'proactive',
      'handsFree',
    ];
    const patch = {};
    for (const key of allowed) {
      if (key in req.body) patch[key] = req.body[key];
    }
    const settings = await saveSettings(patch);
    res.json(settings);
  } catch (error) {
    next(error);
  }
});

/* ------------------------------------------------------------------ */
/* Conversations                                                       */
/* ------------------------------------------------------------------ */

app.get('/api/conversations', async (_req, res, next) => {
  try {
    const { rows } = await q(
      `select c.*, (select count(*) from messages m where m.conversation_id = c.id)::int as message_count
         from conversations c order by c.updated_at desc limit 60`
    );
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

app.post('/api/conversations', async (req, res, next) => {
  try {
    const { rows } = await q(
      'insert into conversations (title) values ($1) returning *',
      [titleFrom(req.body?.title || 'New conversation')]
    );
    res.status(201).json(rows[0]);
  } catch (error) {
    next(error);
  }
});

app.patch('/api/conversations/:id', async (req, res, next) => {
  try {
    const { rows } = await q(
      'update conversations set title = $2, updated_at = now() where id = $1 returning *',
      [req.params.id, titleFrom(req.body?.title)]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Conversation not found' });
    res.json(rows[0]);
  } catch (error) {
    next(error);
  }
});

app.delete('/api/conversations/:id', async (req, res, next) => {
  try {
    await q('delete from conversations where id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.get('/api/conversations/:id/messages', async (req, res, next) => {
  try {
    const { rows } = await q(
      'select * from messages where conversation_id = $1 order by id asc',
      [req.params.id]
    );
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

/* ------------------------------------------------------------------ */
/* Chat (SSE stream)                                                   */
/* ------------------------------------------------------------------ */

app.post('/api/chat', async (req, res, next) => {
  const userText = String(req.body?.text || '').trim();
  if (!userText) return res.status(400).json({ error: 'Message is empty' });

  try {
    const settings = await getSettings();

    let conversation = null;
    if (req.body?.conversationId) {
      const { rows } = await q('select * from conversations where id = $1', [
        req.body.conversationId,
      ]);
      conversation = rows[0] || null;
    }
    if (!conversation) {
      const { rows } = await q(
        'insert into conversations (title) values ($1) returning *',
        [titleFrom(userText)]
      );
      conversation = rows[0];
    }

    const { rows: userRows } = await q(
      'insert into messages (conversation_id, role, content) values ($1, $2, $3) returning *',
      [conversation.id, 'user', userText]
    );
    const userMessage = userRows[0];

    // Reminders are parsed deterministically so the time is always right.
    let reminder = null;
    const parsed = parseReminder(userText);
    if (parsed) {
      const { rows } = await q(
        'insert into reminders (text, due_at, source) values ($1, $2, $3) returning *',
        [parsed.text, parsed.dueAt, 'chat']
      );
      reminder = rows[0];
    }

    // Explicit "remember that ..." is captured immediately.
    let savedMemory = null;
    if (settings.memoryEnabled) {
      const explicit = detectExplicitMemory(userText);
      if (explicit) {
        savedMemory = await addMemory(explicit.text, explicit.category, 'chat');
      }
    }

    const { rows: historyDesc } = await q(
      `select role, content from messages where conversation_id = $1 and role <> 'system'
         order by id desc limit 10`,
      [conversation.id]
    );
    const history = historyDesc.reverse();

    const memories = settings.memoryEnabled
      ? (
          await q(
            'select text, category, pinned from memories order by pinned desc, created_at desc limit 40'
          )
        ).rows
      : [];

    const replyLanguage =
      settings.language === 'auto' ? detectLanguage(userText) : settings.language;

    const system = buildSystemPrompt(settings, memories, replyLanguage);
    const messages = [
      { role: 'system', content: system },
      ...history.map((m) => ({ role: m.role, content: m.content })),
    ];

    if (reminder) {
      messages.push({
        role: 'system',
        content: `You just set a reminder for the user: "${reminder.text}" — ${describeDue(
          reminder.due_at
        )}. Confirm it warmly in one short spoken-style sentence, speaking to the user. Do not read the date like a robot and do not use bullet points.`,
      });
    }
    if (savedMemory) {
      messages.push({
        role: 'system',
        content:
          'You just saved something to your memory book. Acknowledge it warmly in one short sentence, speaking to the user as "you". Never repeat the saved note word-for-word and never speak about the user in the third person.',
      });
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const send = (payload) => res.write(`data: ${JSON.stringify(payload)}\n\n`);
    send({ type: 'start', conversation: { id: conversation.id, title: conversation.title }, userMessage });

    const controller = new AbortController();
    req.on('close', () => controller.abort());

    let full = '';
    const fixer = replyLanguage === 'en' ? null : createAfrikaansFixer();
    try {
      for await (const token of streamChat(messages, { signal: controller.signal })) {
        const text = fixer ? fixer.push(token) : token;
        if (!text) continue;
        full += text;
        send({ type: 'token', text });
      }
      if (fixer) {
        const tail = fixer.flush();
        if (tail) {
          full += tail;
          send({ type: 'token', text: tail });
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        send({ type: 'error', error: friendlyAiError(error) });
      }
      // Nothing was said, so don't leave a dangling user turn in the history.
      await q('delete from messages where id = $1', [userMessage.id]).catch(() => {});
      return res.end();
    }

    const content = full.trim();
    if (!content) {
      send({ type: 'error', error: 'I lost my train of thought. Ask me again?' });
      await q('delete from messages where id = $1', [userMessage.id]).catch(() => {});
      return res.end();
    }

    const { rows: assistantRows } = await q(
      'insert into messages (conversation_id, role, content, meta) values ($1, $2, $3, $4) returning *',
      [
        conversation.id,
        'assistant',
        content,
        JSON.stringify(reminder ? { reminderId: reminder.id } : {}),
      ]
    );
    await q('update conversations set updated_at = now() where id = $1', [conversation.id]);

    send({
      type: 'done',
      message: assistantRows[0],
      userMessage,
      reminder: reminder
        ? { ...reminder, dueLabel: describeDue(reminder.due_at) }
        : null,
      memorySaved: savedMemory && !savedMemory.duplicate ? savedMemory.text : null,
    });
    res.end();

    // Quiet memory extraction runs after the reply, on new user messages only.
    if (settings.memoryEnabled) {
      maybeExtract(conversation.id).catch(() => {});
    }
  } catch (error) {
    if (res.headersSent) {
      res.end();
    } else {
      next(error);
    }
  }
});

let extracting = false;
async function maybeExtract(conversationId) {
  if (extracting) return;
  extracting = true;
  try {
    const metaKey = `memory-extract:${conversationId}`;
    const last = await getMeta(metaKey);
    const { rows } = await q(
      `select id, content from messages
        where conversation_id = $1 and role = 'user' and id > $2
        order by id asc limit 8`,
      [conversationId, Number(last || 0)]
    );
    // Wait for a few turns so extraction doesn't rewrite the system prompt
    // (and cool the model's cache) after every single message.
    if (rows.length < 3) return;

    const text = rows.map((r) => `- ${r.content}`).join('\n');
    await extractMemories(text);
    await setMeta(metaKey, rows[rows.length - 1].id);
  } catch {
    // Memory extraction is best-effort; a failure never affects the chat.
  } finally {
    extracting = false;
  }
}

/* ------------------------------------------------------------------ */
/* Memories                                                            */
/* ------------------------------------------------------------------ */

app.get('/api/memories', async (_req, res, next) => {
  try {
    const { rows } = await q('select * from memories order by pinned desc, created_at desc');
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

app.post('/api/memories', async (req, res, next) => {
  try {
    const memory = await addMemory(req.body?.text, req.body?.category || 'fact', 'manual');
    if (!memory) return res.status(400).json({ error: 'Memory text is required' });
    res.status(201).json(memory);
  } catch (error) {
    next(error);
  }
});

app.patch('/api/memories/:id', async (req, res, next) => {
  try {
    const { rows } = await q(
      'update memories set text = coalesce($2, text), category = coalesce($3, category), pinned = coalesce($4, pinned) where id = $1 returning *',
      [req.params.id, req.body?.text ?? null, req.body?.category ?? null, req.body?.pinned ?? null]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Memory not found' });
    res.json(rows[0]);
  } catch (error) {
    next(error);
  }
});

app.delete('/api/memories/:id', async (req, res, next) => {
  try {
    await q('delete from memories where id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

/* ------------------------------------------------------------------ */
/* Tasks                                                               */
/* ------------------------------------------------------------------ */

app.get('/api/tasks', async (_req, res, next) => {
  try {
    const { rows } = await q(
      'select * from tasks order by done asc, coalesce(due_at, created_at) asc'
    );
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

app.post('/api/tasks', async (req, res, next) => {
  try {
    const title = String(req.body?.title || '').trim();
    if (!title) return res.status(400).json({ error: 'Task title is required' });
    const { rows } = await q(
      'insert into tasks (title, notes, due_at) values ($1, $2, $3) returning *',
      [title, req.body?.notes || '', req.body?.dueAt || null]
    );
    res.status(201).json(rows[0]);
  } catch (error) {
    next(error);
  }
});

app.patch('/api/tasks/:id', async (req, res, next) => {
  try {
    const { rows } = await q(
      `update tasks set
         title = coalesce($2, title),
         notes = coalesce($3, notes),
         due_at = case when $4::boolean then $5::timestamptz else due_at end,
         done = coalesce($6, done)
       where id = $1 returning *`,
      [
        req.params.id,
        req.body?.title ?? null,
        req.body?.notes ?? null,
        'dueAt' in req.body,
        req.body?.dueAt ?? null,
        req.body?.done ?? null,
      ]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Task not found' });
    res.json(rows[0]);
  } catch (error) {
    next(error);
  }
});

app.delete('/api/tasks/:id', async (req, res, next) => {
  try {
    await q('delete from tasks where id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

/* ------------------------------------------------------------------ */
/* Notes                                                               */
/* ------------------------------------------------------------------ */

app.get('/api/notes', async (_req, res, next) => {
  try {
    const { rows } = await q('select * from notes order by updated_at desc');
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

app.post('/api/notes', async (req, res, next) => {
  try {
    const { rows } = await q(
      'insert into notes (title, body) values ($1, $2) returning *',
      [String(req.body?.title || '').trim() || 'Note', String(req.body?.body || '')]
    );
    res.status(201).json(rows[0]);
  } catch (error) {
    next(error);
  }
});

app.patch('/api/notes/:id', async (req, res, next) => {
  try {
    const { rows } = await q(
      'update notes set title = coalesce($2, title), body = coalesce($3, body), updated_at = now() where id = $1 returning *',
      [req.params.id, req.body?.title ?? null, req.body?.body ?? null]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Note not found' });
    res.json(rows[0]);
  } catch (error) {
    next(error);
  }
});

app.delete('/api/notes/:id', async (req, res, next) => {
  try {
    await q('delete from notes where id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

/* ------------------------------------------------------------------ */
/* Reminders                                                           */
/* ------------------------------------------------------------------ */

app.get('/api/reminders', async (_req, res, next) => {
  try {
    const { rows } = await q(
      'select * from reminders where done = false order by due_at asc'
    );
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

app.post('/api/reminders', async (req, res, next) => {
  try {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Reminder text is required' });
    if (!req.body?.dueAt) return res.status(400).json({ error: 'Reminder time is required' });
    const { rows } = await q(
      'insert into reminders (text, due_at, source) values ($1, $2, $3) returning *',
      [text, req.body.dueAt, 'manual']
    );
    res.status(201).json({ ...rows[0], dueLabel: describeDue(rows[0].due_at) });
  } catch (error) {
    next(error);
  }
});

app.patch('/api/reminders/:id', async (req, res, next) => {
  try {
    const { rows } = await q(
      `update reminders set
         text = coalesce($2, text),
         due_at = coalesce($3::timestamptz, due_at),
         done = coalesce($4, done)
       where id = $1 returning *`,
      [req.params.id, req.body?.text ?? null, req.body?.dueAt ?? null, req.body?.done ?? null]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Reminder not found' });
    res.json({ ...rows[0], dueLabel: describeDue(rows[0].due_at) });
  } catch (error) {
    next(error);
  }
});

app.delete('/api/reminders/:id', async (req, res, next) => {
  try {
    await q('delete from reminders where id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.get('/api/reminders/due', async (_req, res, next) => {
  try {
    const { rows } = await q(
      `select * from reminders
        where done = false and notified = false and due_at <= now()
        order by due_at asc limit 5`
    );
    if (rows.length) {
      await q('update reminders set notified = true where id = any($1::int[])', [
        rows.map((r) => r.id),
      ]);
    }
    res.json(rows.map((r) => ({ ...r, dueLabel: describeDue(r.due_at) })));
  } catch (error) {
    next(error);
  }
});

/* ------------------------------------------------------------------ */
/* Daily plan & proactive suggestions                                  */
/* ------------------------------------------------------------------ */

function deterministicPlan({ tasks, reminders, settings }) {
  const lines = [];
  if (reminders.length) {
    lines.push(
      `**Fixed points today**\n${reminders
        .map((r) => `- ${new Intl.DateTimeFormat('en-ZA', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(r.due_at))} — ${r.text}`)
        .join('\n')}`
    );
  }
  const open = tasks.filter((t) => !t.done);
  if (open.length) {
    lines.push(
      `**To move forward**\n${open.slice(0, 6).map((t) => `- ${t.title}`).join('\n')}`
    );
  }
  if (!lines.length) {
    lines.push(
      `Nothing is on the books yet${settings.ownerName ? `, ${settings.ownerName}` : ''}. Add a task or a reminder and I'll shape the day around it.`
    );
  }
  return lines.join('\n\n');
}

app.get('/api/plan', async (req, res, next) => {
  try {
    const key = todayKey();
    const cached = req.query.refresh ? null : await getMeta(`plan:${key}`);
    if (cached) return res.json(cached);

    const settings = await getSettings();
    const [tasks, reminders, memories] = await Promise.all([
      q('select * from tasks order by done asc, coalesce(due_at, created_at) asc'),
      q('select * from reminders where done = false order by due_at asc'),
      q('select text from memories order by pinned desc, created_at desc limit 12'),
    ]);

    const context = {
      date: key,
      time: nowContext().time,
      owner: settings.ownerName || 'my person',
      tasks: tasks.rows.map((t) => ({ title: t.title, done: t.done, due: t.due_at })),
      reminders: reminders.rows.map((r) => ({ text: r.text, due: r.due_at })),
      memories: memories.rows.map((m) => m.text),
    };

    let text = '';
    try {
      text = await complete(
        [
          {
            role: 'system',
            content: `You are Melissa, a warm South African personal assistant. Write ${context.owner}'s plan for today in 3 short sections using markdown bold headings: "Morning", "Afternoon", "Evening". Keep it practical and calm, maximum 90 words total. Use the tasks, reminders and memories provided. Do not invent tasks. If there is very little to do, say so kindly and suggest one small useful thing.`,
          },
          { role: 'user', content: JSON.stringify(context) },
        ],
        { numPredict: 200, temperature: 0.5, timeout: 45000 }
      );
    } catch {
      text = '';
    }

    const payload = text
      ? { date: key, text, generated: true, source: 'melissa' }
      : { date: key, text: deterministicPlan({ tasks: tasks.rows, reminders: reminders.rows, settings }), generated: false, source: 'basic' };

    await setMeta(`plan:${key}`, payload);
    res.json(payload);
  } catch (error) {
    next(error);
  }
});

function fallbackSuggestions({ tasks, reminders }) {
  const items = [];
  const overdue = tasks.filter((t) => t.due_at && new Date(t.due_at) < new Date());
  if (overdue.length) {
    items.push({
      title: 'Clear one overdue thing',
      detail: `"${overdue[0].title}" is still open — a small start beats a perfect plan.`,
    });
  }
  if (reminders.length) {
    items.push({
      title: 'Prep before it hits',
      detail: `You have "${reminders[0].text}" coming up — get ready a little early.`,
    });
  }
  items.push({
    title: 'One quiet minute',
    detail: 'Tell me one thing that would make today feel lighter, and we will make space for it.',
  });
  items.push({
    title: 'Pick the smallest step',
    detail: 'Choose the tiniest useful action on your list and do only that for ten minutes.',
  });
  return items;
}

app.get('/api/suggestions', async (req, res, next) => {
  try {
    const key = todayKey();
    const cached = req.query.refresh ? null : await getMeta(`suggestions:${key}`);
    if (cached) return res.json(cached);

    const settings = await getSettings();
    const [tasks, reminders, memories] = await Promise.all([
      q('select * from tasks where done = false limit 10'),
      q('select * from reminders where done = false order by due_at asc limit 5'),
      q('select text from memories order by pinned desc, created_at desc limit 12'),
    ]);

    const context = {
      owner: settings.ownerName || 'my person',
      tasks: tasks.rows.map((t) => t.title),
      reminders: reminders.rows.map((r) => `${r.text} (${describeDue(r.due_at)})`),
      memories: memories.rows.map((m) => m.text),
    };

    let items = [];
    try {
      const raw = await complete(
        [
          {
            role: 'system',
            content: `You are Melissa, a proactive South African personal assistant. Suggest exactly 3 short, useful ideas for the user today, based on their tasks, reminders and memories.
Rules: each title is 2-5 plain words with spaces (never "PlanTheCall" and never "..."). Each detail is one short sentence, specific and personal, mentioning something from their own list.
Return ONLY a JSON array of exactly 3 objects in this shape: [{"title":"<2-5 words>","detail":"<one short sentence>"}]
Write real ideas — never repeat these instructions.`,
          },
          { role: 'user', content: JSON.stringify(context) },
        ],
        { format: 'json', numPredict: 320, temperature: 0.6, timeout: 45000 }
      );
      const parsed = JSON.parse(raw);
      items = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
          ? parsed.items
          : parsed?.title
            ? [parsed]
            : Object.entries(parsed || {})
                .filter(([, detail]) => typeof detail === 'string')
                .map(([title, detail]) => ({ title, detail }));
    } catch {
      items = [];
    }

    const clean = (items || [])
      .filter((item) => item && typeof item.title === 'string' && typeof item.detail === 'string')
      .map((item) => ({
        title: item.title.replace(/\.{2,}/g, '').replace(/^[["'\s]+|[\]"'\s]+$/g, '').trim().slice(0, 60),
        detail: item.detail.trim().slice(0, 200),
      }))
      .filter((item) => item.title.length > 2 && item.detail.length > 8)
      .slice(0, 3);

    if (clean.length < 3) {
      const extra = fallbackSuggestions({ tasks: tasks.rows, reminders: reminders.rows });
      for (const item of extra) {
        if (clean.length >= 3) break;
        if (!clean.some((existing) => existing.title.toLowerCase() === item.title.toLowerCase())) {
          clean.push(item);
        }
      }
    }
    items = clean;

    const payload = { date: key, items };
    await setMeta(`suggestions:${key}`, payload);
    res.json(payload);
  } catch (error) {
    next(error);
  }
});

/* ------------------------------------------------------------------ */
/* Backup, restore & privacy                                           */
/* ------------------------------------------------------------------ */

app.get('/api/export', async (_req, res, next) => {
  try {
    const [settings, conversations, messages, memories, tasks, notes, reminders] =
      await Promise.all([
        getSettings(),
        q('select * from conversations order by id'),
        q('select * from messages order by id'),
        q('select * from memories order by id'),
        q('select * from tasks order by id'),
        q('select * from notes order by id'),
        q('select * from reminders order by id'),
      ]);

    res.setHeader(
      'Content-Disposition',
      `attachment; filename="melissa-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.json({
      app: 'melissa',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: settings,
      conversations: conversations.rows,
      messages: messages.rows,
      memories: memories.rows,
      tasks: tasks.rows,
      notes: notes.rows,
      reminders: reminders.rows,
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/import', async (req, res, next) => {
  const data = req.body;
  if (!data || data.app !== 'melissa') {
    return res.status(400).json({ error: 'That file is not a MELISSA backup.' });
  }

  const client = await (await import('./db.js')).pool.connect();
  try {
    await client.query('begin');
    await client.query('truncate messages, conversations, memories, tasks, notes, reminders restart identity cascade');

    const conversationMap = new Map();
    for (const c of data.conversations || []) {
      const { rows } = await client.query(
        'insert into conversations (title, created_at, updated_at) values ($1, $2, $3) returning id',
        [c.title || 'Conversation', c.created_at || new Date(), c.updated_at || new Date()]
      );
      conversationMap.set(c.id, rows[0].id);
    }
    for (const m of data.messages || []) {
      const target = conversationMap.get(m.conversation_id);
      if (!target) continue;
      await client.query(
        'insert into messages (conversation_id, role, content, meta, created_at) values ($1, $2, $3, $4, $5)',
        [target, m.role, m.content, m.meta || {}, m.created_at || new Date()]
      );
    }
    for (const m of data.memories || []) {
      await client.query(
        'insert into memories (text, category, source, pinned, created_at) values ($1, $2, $3, $4, $5)',
        [m.text, m.category || 'fact', m.source || 'restore', Boolean(m.pinned), m.created_at || new Date()]
      );
    }
    for (const t of data.tasks || []) {
      await client.query(
        'insert into tasks (title, notes, due_at, done, created_at) values ($1, $2, $3, $4, $5)',
        [t.title, t.notes || '', t.due_at || null, Boolean(t.done), t.created_at || new Date()]
      );
    }
    for (const n of data.notes || []) {
      await client.query(
        'insert into notes (title, body, created_at, updated_at) values ($1, $2, $3, $4)',
        [n.title || 'Note', n.body || '', n.created_at || new Date(), n.updated_at || new Date()]
      );
    }
    for (const r of data.reminders || []) {
      await client.query(
        'insert into reminders (text, due_at, done, notified, source, created_at) values ($1, $2, $3, $4, $5, $6)',
        [r.text, r.due_at, Boolean(r.done), Boolean(r.notified), r.source || 'restore', r.created_at || new Date()]
      );
    }
    if (data.settings && typeof data.settings === 'object') {
      await client.query('update settings set data = $1, updated_at = now() where id = 1', [
        JSON.stringify(data.settings),
      ]);
    }
    await client.query('commit');
    res.json({ ok: true });
  } catch (error) {
    await client.query('rollback').catch(() => {});
    next(error);
  } finally {
    client.release();
  }
});

app.post('/api/wipe', async (req, res, next) => {
  try {
    const what = req.body?.what;
    if (what === 'memories') {
      await q('delete from memories');
    } else if (what === 'conversations') {
      await q('delete from conversations');
    } else if (what === 'all') {
      await q('truncate messages, conversations, memories, tasks, notes, reminders restart identity cascade');
      await q('delete from meta');
    } else {
      return res.status(400).json({ error: 'Unknown wipe target' });
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

/* ------------------------------------------------------------------ */

app.use((error, _req, res, _next) => {
  console.error('[melissa]', error);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

async function start() {
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      await initDb();
      break;
    } catch (error) {
      console.log(`[melissa] waiting for database (${attempt}/30): ${error.message}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[melissa] API listening on ${PORT}`);
  });
}

start();
