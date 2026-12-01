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

// A key held in the app secret store (AZURE_SPEECH_KEY) works for every account
// without anyone re-entering it, including the Android shell. A key saved in
// Voice settings is personal and always wins over this default.
function azureFromEnvironment() {
  const apiKey = String(process.env.AZURE_SPEECH_KEY || '').trim();
  if (!apiKey) return null;
  return {
    apiKey,
    region: String(process.env.AZURE_SPEECH_REGION || 'southafricanorth').trim(),
    voice: String(process.env.AZURE_SPEECH_VOICE || '').trim(),
    source: 'server',
  };
}

async function azureConfig(userId) {
  const saved = await integration(userId, 'azure');
  if (saved?.apiKey && saved?.region) return { ...saved, source: 'settings' };
  return azureFromEnvironment();
}

function withV1(base) {
  const clean = String(base || '').replace(/\/$/, '');
  return /\/v1$/.test(clean) ? clean : `${clean}/v1`;
}

// South African neural voices. Azure is the only mainstream provider that
// ships en-ZA and af-ZA female voices; neither has a Cape Coloured variant.
const AZURE_VOICE = { en: 'en-ZA-LeahNeural', af: 'af-ZA-AdriNeural' };

function ssmlEscape(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function prosodyPercent(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n === 1) return '+0%';
  return `${n > 1 ? '+' : '-'}${Math.round(Math.abs(n - 1) * 100)}%`;
}

router.get(
  '/engines',
  requireUser,
  asyncRoute(async (req, res) => {
    const [whisper, piper, azure] = await Promise.all([
      integration(req.user.id, 'whisper'),
      integration(req.user.id, 'piper'),
      azureConfig(req.user.id),
    ]);
    res.json({
      browser: {
        available: true,
        stt: 'Web Speech API (Chrome/Edge on desktop and Android Chrome)',
        tts: 'Browser speech synthesis',
        southAfricanVoices: 'Depends on the voices installed on the device; check the voice list in this page.',
      },
      whisper: { configured: !!whisper?.baseUrl, engine: 'Whisper-compatible (OpenAI audio API)' },
      piper: { configured: !!piper?.baseUrl, engine: 'Piper-compatible HTTP server' },
      azure: {
        configured: !!(azure?.apiKey && azure?.region),
        engine: 'Azure AI Speech',
        voices: [AZURE_VOICE.en, AZURE_VOICE.af],
        region: azure?.region || '',
        source: azure?.source || null,
      },
      note: 'The device voice works without setup. Azure Speech is the only provider here with South African English and Afrikaans neural voices; Piper uses whichever voice model you serve.',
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
    const { text: rawText, lang, rate, pitch, voice } = req.body || {};
    const text = String(rawText || '').slice(0, 4000);
    if (!text) throw badRequest('Nothing to speak.');

    // Azure AI Speech: authentic South African English (Leah) and Afrikaans (Adri).
    const azure = await azureConfig(req.user.id);
    if (azure?.apiKey && azure?.region) {
      const language = String(lang || 'en-ZA');
      const voiceName =
        typeof voice === 'string' && /Neural$/.test(voice)
          ? voice
          : azure.voice || (language.toLowerCase().startsWith('af') ? AZURE_VOICE.af : AZURE_VOICE.en);
      const ssml = `<speak version="1.0" xml:lang="${language}"><voice name="${voiceName}"><prosody rate="${prosodyPercent(rate)}" pitch="${prosodyPercent(pitch)}">${ssmlEscape(text)}</prosody></voice></speak>`;
      const response = await fetch(`https://${azure.region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': azure.apiKey,
          'content-type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        },
        body: ssml,
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) {
        throw new AppError(502, 'azure_error', `Azure Speech returned ${response.status}. Check the region and key in Voice settings.`);
      }
      res.setHeader('content-type', 'audio/mpeg');
      res.setHeader('x-eva-voice', voiceName);
      res.send(Buffer.from(await response.arrayBuffer()));
      return;
    }

    const config = await integration(req.user.id, 'piper');
    if (!config?.baseUrl) {
      throw new AppError(409, 'voice_not_configured', 'No server voice is configured. Use the device voice, or add Azure Speech or Piper in Voice settings.');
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
