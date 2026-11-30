import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const here = path.dirname(fileURLToPath(import.meta.url));

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
});

// A dropped idle connection (database restart, network blip) must not take the
// API process down; pg reports it here instead of throwing.
pool.on('error', (err) => console.error('[db] idle client error:', err.message));

export async function q(sql, params = []) {
  return pool.query(sql, params);
}

export async function one(sql, params = []) {
  const { rows } = await pool.query(sql, params);
  return rows[0] || null;
}

export async function many(sql, params = []) {
  const { rows } = await pool.query(sql, params);
  return rows;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function initDb({ attempts = 30 } = {}) {
  const schema = fs.readFileSync(path.join(here, 'schema.sql'), 'utf8');
  for (let i = 1; i <= attempts; i += 1) {
    try {
      await pool.query(schema);
      return;
    } catch (err) {
      if (i === attempts) throw err;
      console.warn(`[db] not ready (${err.code || err.message}); retry ${i}/${attempts}`);
      await sleep(2000);
    }
  }
}
