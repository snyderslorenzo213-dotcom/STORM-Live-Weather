import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { Pool } = pg;

export const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    'postgres://melissa:melissa_local_dev@db:5432/melissa',
  max: 6,
});

export const DEFAULT_SETTINGS = {
  onboarded: false,
  ownerName: '',
  city: 'Cape Town',
  businessName: '',
  businessTagline: '',
  businessHours: '09:00 - 17:00',
  language: 'auto', // auto | en | af | kaaps
  warmth: 72,
  playfulness: 58,
  directness: 55,
  formality: 45,
  brevity: 55,
  personaNotes: '',
  accent: 'amber', // amber | rose | teal | violet
  voiceEnabled: true,
  autoSpeak: true,
  voiceName: '',
  rate: 1,
  pitch: 1,
  memoryEnabled: true,
  proactive: true,
  handsFree: false,
};

export async function initDb() {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
}

export async function getSettings() {
  const { rows } = await pool.query('select data from settings where id = 1');
  return { ...DEFAULT_SETTINGS, ...(rows[0]?.data || {}) };
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await pool.query(
    'update settings set data = $1, updated_at = now() where id = 1',
    [JSON.stringify(next)]
  );
  return next;
}

export async function getMeta(key) {
  const { rows } = await pool.query('select value from meta where key = $1', [key]);
  return rows[0]?.value ?? null;
}

export async function setMeta(key, value) {
  await pool.query(
    `insert into meta (key, value, updated_at) values ($1, $2, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, JSON.stringify(value)]
  );
}

export const q = (sql, params) => pool.query(sql, params);
