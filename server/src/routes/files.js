import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { many, one, q } from '../db.js';
import { uid } from '../crypto.js';
import { AppError, asyncRoute, badRequest, notFound } from '../errors.js';
import { requireUser } from '../auth.js';
import { getPreferences } from '../lib/prefs.js';
import { completeForUser } from '../ai/router.js';
import { documentQuestionPrompt } from '../ai/prompts.js';
import { ensureDir, safeFetch } from '../lib/http.js';
import { listProviders } from '../ai/router.js';

const router = express.Router();
const DATA_DIR = process.env.DATA_DIR || '/data/files';
ensureDir(DATA_DIR);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, DATA_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').slice(0, 12);
      cb(null, `${uid()}${ext}`);
    },
  }),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
});

function classify(mime, name) {
  const lower = String(name || '').toLowerCase();
  if (String(mime).startsWith('image/')) return 'image';
  if (mime === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf';
  if (String(mime).startsWith('text/') || /\.(txt|md|csv|json|log|yml|yaml|xml|html?)$/.test(lower)) return 'text';
  if (/spreadsheet|excel|csv/.test(mime) || /\.(xlsx?|csv)$/.test(lower)) return 'sheet';
  if (/\.(docx?|pptx?|rtf|odt)$/.test(lower)) return 'document';
  return 'file';
}

async function extractText(file) {
  if (file.kind === 'text' || file.kind === 'sheet') {
    const buf = await fs.readFile(file.storage_path);
    if (buf.length > 2 * 1024 * 1024) return null;
    return buf.toString('utf8').slice(0, 200000);
  }
  if (file.kind === 'pdf') {
    try {
      const mod = await import('pdf-parse/lib/pdf-parse.js');
      const pdf = mod.default || mod;
      const buf = await fs.readFile(file.storage_path);
      const data = await pdf(buf);
      return String(data.text || '').slice(0, 200000);
    } catch (err) {
      console.warn('[files] pdf extract failed:', err.message);
      return null;
    }
  }
  return null;
}

router.post(
  '/',
  requireUser,
  upload.single('file'),
  asyncRoute(async (req, res) => {
    if (!req.file) throw badRequest('No file received.');
    const kind = classify(req.file.mimetype, req.file.originalname);
    const id = uid();
    const row = {
      id,
      user_id: req.user.id,
      name: String(req.file.originalname || 'upload').slice(0, 200),
      mime: req.file.mimetype || 'application/octet-stream',
      size: req.file.size,
      storage_path: req.file.path,
      kind,
    };
    await q(
      `insert into files (id, user_id, name, mime, size, storage_path, kind) values ($1,$2,$3,$4,$5,$6,$7)`,
      [row.id, row.user_id, row.name, row.mime, row.size, row.storage_path, row.kind],
    );
    const extracted = await extractText(row);
    if (extracted) await q('update files set extracted_text = $1 where id = $2', [extracted, id]);
    const saved = await one('select id, name, mime, size, kind, created_at, (extracted_text is not null) as has_text from files where id = $1', [id]);
    res.status(201).json({ file: saved });
  }),
);

router.get(
  '/',
  requireUser,
  asyncRoute(async (req, res) => {
    const rows = await many(
      `select id, name, mime, size, kind, analysis, created_at, (extracted_text is not null) as has_text
         from files where user_id = $1 order by created_at desc limit 200`,
      [req.user.id],
    );
    res.json({ files: rows });
  }),
);

router.get(
  '/:id/text',
  requireUser,
  asyncRoute(async (req, res) => {
    const row = await one('select * from files where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    if (!row) throw notFound('File not found.');
    res.json({ name: row.name, text: row.extracted_text || '', kind: row.kind });
  }),
);

router.get(
  '/:id/download',
  requireUser,
  asyncRoute(async (req, res) => {
    const row = await one('select * from files where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    if (!row) throw notFound('File not found.');
    res.setHeader('content-type', row.mime);
    res.setHeader('content-disposition', `attachment; filename="${encodeURIComponent(row.name)}"`);
    res.sendFile(path.resolve(row.storage_path));
  }),
);

router.delete(
  '/:id',
  requireUser,
  asyncRoute(async (req, res) => {
    const row = await one('select * from files where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    if (!row) throw notFound('File not found.');
    await q('delete from files where id = $1 and user_id = $2', [row.id, req.user.id]);
    await fs.unlink(row.storage_path).catch(() => {});
    res.json({ ok: true });
  }),
);

router.post(
  '/:id/analyse',
  requireUser,
  asyncRoute(async (req, res) => {
    const row = await one('select * from files where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    if (!row) throw notFound('File not found.');
    const prefs = await getPreferences(req.user.id);

    if (row.kind === 'image') {
      const buf = await fs.readFile(row.storage_path);
      if (buf.length > 6 * 1024 * 1024) throw badRequest('This image is too large to analyse (max 6 MB).');
      const { text, route } = await completeForUser({
        userId: req.user.id,
        task: 'vision',
        temperature: 0.4,
        maxTokens: 1200,
        messages: [
          {
            role: 'system',
            content:
              'You are EVA analysing an image for the user. Describe what is actually visible. Transcribe text accurately. If something is unclear or unreadable, say so. Never guess at identities.',
          },
          {
            role: 'user',
            content: [
              { type: 'text', text: String(req.body?.prompt || 'Describe this image and transcribe any text. Note anything important.') },
              { type: 'image_url', image_url: { url: `data:${row.mime};base64,${buf.toString('base64')}` } },
            ],
          },
        ],
      });
      const analysis = { kind: 'image', text, model: route?.model || null, at: new Date().toISOString() };
      await q('update files set analysis = $1::jsonb where id = $2', [JSON.stringify(analysis), row.id]);
      res.json({ analysis });
      return;
    }

    if (!row.extracted_text) {
      throw badRequest(
        row.kind === 'pdf'
          ? 'No text could be extracted from this PDF (it may be scanned images). Try uploading it as an image for vision analysis.'
          : 'This file type has no extractable text yet. Supported: text, CSV, Markdown, JSON and PDF.',
      );
    }
    const { text, route } = await completeForUser({
      userId: req.user.id,
      task: 'summarisation',
      temperature: 0.3,
      maxTokens: 1400,
      messages: [
        {
          role: 'system',
          content:
            'Summarise the document for the user. Be faithful to the text: do not add facts that are not present. Structure with a short overview and the key points. State the language you found it in.',
        },
        { role: 'user', content: `Document: ${row.name}\n\n${row.extracted_text.slice(0, 16000)}` },
      ],
    });
    const analysis = { kind: 'summary', text, model: route?.model || null, at: new Date().toISOString() };
    await q('update files set analysis = $1::jsonb where id = $2', [JSON.stringify(analysis), row.id]);
    void prefs;
    res.json({ analysis });
  }),
);

router.post(
  '/generate',
  requireUser,
  asyncRoute(async (req, res) => {
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) throw badRequest('Describe the image you want to generate.');
    const providers = await listProviders(req.user.id);
    const provider = providers.find((p) => p.api_key && ['openai', 'custom'].includes(p.kind));
    if (!provider) {
      throw new AppError(409, 'no_image_provider', 'Image generation needs an OpenAI-compatible provider with an API key in Settings → Providers.');
    }
    const model = String(req.body?.model || 'dall-e-3');
    let response;
    try {
      response = await safeFetch(
        `${provider.base_url.replace(/\/$/, '')}/images/generations`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${provider.api_key}` },
          body: JSON.stringify({ model, prompt, size: '1024x1024', n: 1, response_format: 'b64_json' }),
        },
        { timeoutMs: 120000 },
      );
    } catch (err) {
      throw new AppError(502, 'image_generation_failed', 'The image request could not reach the provider.', { detail: err.message });
    }
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 400);
      throw new AppError(502, 'image_generation_failed', `The provider could not generate an image (${response.status}). Check that your model supports image generation.`, {
        detail,
      });
    }
    const json = await response.json();
    const item = json.data?.[0];
    let buffer = null;
    if (item?.b64_json) buffer = Buffer.from(item.b64_json, 'base64');
    else if (item?.url) {
      const image = await safeFetch(item.url, {}, { timeoutMs: 60000 });
      if (image.ok) buffer = Buffer.from(await image.arrayBuffer());
    }
    if (!buffer) throw new AppError(502, 'image_generation_failed', 'The provider returned no image data.');
    const id = uid();
    const filePath = path.join(DATA_DIR, `${id}.png`);
    await fs.writeFile(filePath, buffer);
    await q(
      `insert into files (id, user_id, name, mime, size, storage_path, kind, analysis)
       values ($1,$2,$3,'image/png',$4,$5,'image',$6::jsonb)`,
      [
        id,
        req.user.id,
        `eva-image-${new Date().toISOString().slice(0, 10)}-${id.slice(0, 6)}.png`,
        buffer.length,
        filePath,
        JSON.stringify({ kind: 'generated', prompt, model, at: new Date().toISOString() }),
      ],
    );
    const saved = await one('select id, name, mime, size, kind, analysis, created_at from files where id = $1', [id]);
    res.status(201).json({ file: saved });
  }),
);

router.post(
  '/:id/ask',
  requireUser,
  asyncRoute(async (req, res) => {
    const row = await one('select * from files where id = $1 and user_id = $2', [req.params.id, req.user.id]);
    if (!row) throw notFound('File not found.');
    const question = String(req.body?.question || '').trim();
    if (!question) throw badRequest('Ask a question about the document.');
    if (!row.extracted_text) throw badRequest('This file has no extracted text to answer from.');
    const { text, route } = await completeForUser({
      userId: req.user.id,
      task: 'summarisation',
      temperature: 0.2,
      maxTokens: 1000,
      messages: [
        { role: 'system', content: 'You answer strictly from the provided document and say when the answer is not present.' },
        { role: 'user', content: documentQuestionPrompt(question, row.name, row.extracted_text.slice(0, 18000)) },
      ],
    });
    await q('update files set analysis = $1::jsonb where id = $2', [
      JSON.stringify({ ...(row.analysis || {}), lastQuestion: { question, answer: text, at: new Date().toISOString() } }),
      row.id,
    ]);
    res.json({ answer: text, model: route?.model || null });
  }),
);

export default router;
