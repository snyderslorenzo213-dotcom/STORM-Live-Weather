import express from 'express';
import bcrypt from 'bcryptjs';
import { q } from '../db.js';
import { asyncRoute, badRequest } from '../errors.js';
import { requireUser } from '../auth.js';
import { MODES, getPreferences, ensurePreferences } from '../lib/prefs.js';
import { recordAudit } from '../lib/search.js';

const router = express.Router();

const THEMES = ['midnight', 'violet', 'graphite'];

function mergeJson(current, patch, allowedKeys) {
  const out = { ...(current || {}) };
  for (const [key, value] of Object.entries(patch || {})) {
    if (allowedKeys.includes(key)) out[key] = value;
  }
  return out;
}

router.get(
  '/',
  requireUser,
  asyncRoute(async (req, res) => {
    res.json({ preferences: await ensurePreferences(req.user.id) });
  }),
);

router.patch(
  '/',
  requireUser,
  asyncRoute(async (req, res) => {
    const current = await ensurePreferences(req.user.id);
    const body = req.body || {};
    const next = { ...current };

    if (body.evaName !== undefined) {
      const name = String(body.evaName).trim();
      if (!name || name.length > 24) throw badRequest('EVA’s name must be 1–24 characters.');
      next.evaName = name;
    }
    if (body.personalityMode !== undefined) {
      if (!MODES.includes(body.personalityMode)) throw badRequest('Unknown personality mode.');
      next.personalityMode = body.personalityMode;
    }
    if (body.language !== undefined) {
      if (!['en', 'af'].includes(body.language)) throw badRequest('Supported languages are English and Afrikaans.');
      next.language = body.language;
    }
    if (body.theme !== undefined) {
      if (!THEMES.includes(body.theme)) throw badRequest('Unknown theme.');
      next.theme = body.theme;
    }
    if (body.proactive !== undefined) next.proactive = !!body.proactive;
    if (body.memoryEnabled !== undefined) next.memoryEnabled = !!body.memoryEnabled;
    if (body.memoryPaused !== undefined) next.memoryPaused = !!body.memoryPaused;

    if (body.voice) {
      next.voice = mergeJson(current.voice, body.voice, [
        'engine', 'voiceName', 'lang', 'accent', 'rate', 'pitch', 'volume', 'muted', 'pushToTalk', 'handsFree',
      ]);
      next.voice.rate = Math.min(2, Math.max(0.5, Number(next.voice.rate) || 1));
      next.voice.pitch = Math.min(2, Math.max(0.5, Number(next.voice.pitch) || 1));
      next.voice.volume = Math.min(1, Math.max(0, Number(next.voice.volume) ?? 1));
    }
    if (body.avatar) {
      next.avatar = mergeJson(current.avatar, body.avatar, [
        'style', 'skin', 'hair', 'eyes', 'outfit', 'accent', 'customImageFileId', 'fullScreen',
      ]);
    }
    if (body.device) {
      next.device = mergeJson(current.device, body.device, ['localRuntimeUrl', 'localModel', 'preferLocal', 'deviceRamGb', 'theme']);
    }
    if (body.privacy) {
      next.privacy = mergeJson(current.privacy, body.privacy, [
        'memoryCollection', 'saveAdultConversations', 'shareAnalytics', 'allowToolNetwork', 'requireApprovalSensitive',
      ]);
    }

    let pinHash = undefined;
    if (body.adultEnabled !== undefined) {
      if (body.adultEnabled) {
        const pin = String(body.adultPin || '');
        if (current.hasAdultPin) {
          const row = await q('select adult_pin_hash from user_preferences where user_id = $1', [req.user.id]);
          const ok = await bcrypt.compare(pin, row.rows[0].adult_pin_hash);
          if (!ok) throw badRequest('Adult mode requires your PIN.', 'invalid_pin');
        } else {
          if (!/^\d{4,8}$/.test(pin)) throw badRequest('Set a 4–8 digit PIN to enable adult mode.', 'pin_required');
          pinHash = await bcrypt.hash(pin, 10);
        }
        next.adultEnabled = true;
      } else {
        next.adultEnabled = false;
      }
    }
    if (body.adultPin && !current.hasAdultPin && body.adultEnabled === undefined) {
      if (!/^\d{4,8}$/.test(String(body.adultPin))) throw badRequest('PIN must be 4–8 digits.');
      pinHash = await bcrypt.hash(String(body.adultPin), 10);
    }

    await q(
      `update user_preferences set
        eva_name = $2, personality_mode = $3, language = $4, theme = $5, proactive = $6,
        memory_enabled = $7, memory_paused = $8, adult_enabled = $9,
        voice = $10::jsonb, avatar = $11::jsonb, device = $12::jsonb, privacy = $13::jsonb,
        adult_pin_hash = coalesce($14, adult_pin_hash), updated_at = now()
       where user_id = $1`,
      [
        req.user.id,
        next.evaName,
        next.personalityMode,
        next.language,
        next.theme,
        next.proactive ? 1 : 0,
        next.memoryEnabled ? 1 : 0,
        next.memoryPaused ? 1 : 0,
        next.adultEnabled ? 1 : 0,
        JSON.stringify(next.voice),
        JSON.stringify(next.avatar),
        JSON.stringify(next.device),
        JSON.stringify(next.privacy),
        pinHash || null,
      ],
    );
    await recordAudit(req.user.id, 'preferences.updated', { keys: Object.keys(body) });
    res.json({ preferences: await getPreferences(req.user.id) });
  }),
);

export default router;
