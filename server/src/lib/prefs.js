import { one, q } from '../db.js';
import { uid } from '../crypto.js';

export const MODES = ['standard', 'professional', 'companion', 'creative', 'adult'];

export const DEFAULT_VOICE = {
  engine: 'auto',
  voiceName: '',
  lang: 'en-ZA',
  accent: 'South African English',
  rate: 1,
  pitch: 1,
  volume: 1,
  muted: false,
  pushToTalk: true,
  handsFree: false,
};

export const DEFAULT_AVATAR = {
  style: 'portrait',
  skin: '#e8b79b',
  hair: '#2a1c22',
  eyes: '#3f7d8c',
  outfit: '#1c1b2b',
  accent: '#a855f7',
  customImageFileId: null,
  fullScreen: true,
};

export const DEFAULT_DEVICE = {
  localRuntimeUrl: '',
  localModel: '',
  preferLocal: false,
  deviceRamGb: 6,
  theme: 'midnight',
};

export const DEFAULT_PRIVACY = {
  memoryCollection: true,
  saveAdultConversations: false,
  shareAnalytics: false,
  allowToolNetwork: true,
  requireApprovalSensitive: true,
};

const DEFAULTS = {
  evaName: 'EVA',
  personalityMode: 'companion',
  language: 'en',
  theme: 'midnight',
  proactive: false,
  memoryEnabled: true,
  memoryPaused: false,
  adultEnabled: false,
};

export async function ensurePreferences(userId) {
  await q('insert into user_preferences (user_id) values ($1) on conflict (user_id) do nothing', [userId]);
  return getPreferences(userId);
}

export async function getPreferences(userId) {
  const row = await one('select * from user_preferences where user_id = $1', [userId]);
  if (!row) return shape(null);
  return shape(row);
}

export function shape(row) {
  if (!row) {
    return {
      ...DEFAULTS,
      voice: { ...DEFAULT_VOICE },
      avatar: { ...DEFAULT_AVATAR },
      device: { ...DEFAULT_DEVICE },
      privacy: { ...DEFAULT_PRIVACY },
      hasAdultPin: false,
    };
  }
  return {
    evaName: row.eva_name,
    personalityMode: row.personality_mode,
    language: row.language,
    theme: row.theme,
    proactive: !!row.proactive,
    memoryEnabled: !!row.memory_enabled,
    memoryPaused: !!row.memory_paused,
    adultEnabled: !!row.adult_enabled,
    hasAdultPin: !!row.adult_pin_hash,
    voice: { ...DEFAULT_VOICE, ...(row.voice || {}) },
    avatar: { ...DEFAULT_AVATAR, ...(row.avatar || {}) },
    device: { ...DEFAULT_DEVICE, ...(row.device || {}) },
    privacy: { ...DEFAULT_PRIVACY, ...(row.privacy || {}) },
  };
}

export function newId() {
  return uid();
}
