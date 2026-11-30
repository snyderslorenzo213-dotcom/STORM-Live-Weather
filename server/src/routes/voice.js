import express from 'express';
import multer from 'multer';
import { many } from '../db.js';
import { decryptJson } from '../crypto.js';
import { AppError, asyncRoute, badRequest } from '../errors.js';
import { requireUser } from '../auth.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } });

async function integration(userId, kind) {
  const rows = await many('select * from integrations where user_id = $1 and kind = $2 and enabled', [userId, kind]);
  return rows[0] ? decryptJson(rows[0].config_enc) : null;
}

function withV1(base) {
  const clean = String(base || '').replace(/\/$/, '');
  return /\/v1$/.test(clean) ? clean : `${clean}/v1`;
}

router.get(
  '/engines',
  requireUser,
  asyncRoute(async (req, res) => {
    const [whisper, piper] = await Promise.all([integration(req.user.id, 'whisper'), integration(req.user.id, 'piper')]);
    res.json({
      browser: {
        available: true,
        stt: 'Web Speech API (Chrome/Edge on desktop and Android Chrome)',
        tts: 'Browser speech synthesis',
      },
      whisper: { configured: !!whisper?.baseUrl, engine: 'Whisper-compatible (OpenAI audio API)' },
      piper: { configured: !!piper?.baseUrl, engine: 'Piper-compatible HTTP server' },
      note: 'The browser engine works now. Server engines are used automatically once you configure them.',
    });
  }),
);

router.post(
  '/transcribe',
  requireUser,
  upload.single('audio'),
  asyncRoute(async (req, res) => {
    if (!req.file) throw badRequest('No audio received.');
    const config = await integration(req.user.id, 'whisper');
    if (!config?.baseUrl) {
      throw new AppError(409, 'whisper_not_configured', 'No Whisper-compatible server is configured. Use browser speech recognition, or add a server in Voice settings.');
    }
    const form = new FormData();
    form.append('file', new Blob([req.file.buffer], { type: req.file.mimetype || 'audio/webm' }), 'speech.webm');
    form.append('model', config.model || 'whisper-1');
    const response = await fetch(`${withV1(config.baseUrl)}/audio/transcriptions`, {
      method: 'POST',
      headers: config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {},
      body: form,
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) {
      throw new AppError(502, 'whisper_error', `The speech server returned ${response.status}.`);
    }
    const json = await response.json();
    res.json({ text: String(json.text || '').trim() });
  }),
);

router.post(
  '/speak',
  requireUser,
  asyncRoute(async (req, res) => {
    const text = String(req.body?.text || '').slice(0, 4000);
    if (!text) throw badRequest('Nothing to speak.');
    const config = await integration(req.user.id, 'piper');
    if (!config?.baseUrl) {
      throw new AppError(409, 'piper_not_configured', 'No Piper-compatible server is configured. The browser voice is used by default.');
    }
    const response = await fetch(config.baseUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, voice: config.model || 'en_GB-alba-medium' }),
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) throw new AppError(502, 'piper_error', `The speech server returned ${response.status}.`);
    const type = response.headers.get('content-type') || 'audio/wav';
    res.setHeader('content-type', type);
    const buffer = Buffer.from(await response.arrayBuffer());
    res.send(buffer);
  }),
);

export default router;
