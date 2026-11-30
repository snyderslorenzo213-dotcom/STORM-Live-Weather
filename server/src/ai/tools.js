import { many, q } from '../db.js';
import { uid } from '../crypto.js';
import { safeFetch, stripHtml } from '../lib/http.js';

export const TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'get_current_time',
      description: 'Get the current date and time in the user’s timezone.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'calculate',
      description: 'Evaluate an arithmetic expression exactly (numbers, + - * / % and parentheses).',
      parameters: {
        type: 'object',
        properties: { expression: { type: 'string', description: 'e.g. (1250 * 0.15) + 40' } },
        required: ['expression'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'memory_search',
      description: 'Search the user’s approved long-term memories for relevant facts, preferences, projects or decisions.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'memory_save',
      description: 'Save a durable personal memory the user would expect to be remembered.',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['fact', 'preference', 'project', 'decision', 'person', 'routine'] },
          title: { type: 'string' },
          content: { type: 'string' },
          importance: { type: 'integer', minimum: 1, maximum: 5 },
        },
        required: ['kind', 'title', 'content'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List the files the user has uploaded to EVA.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read the extracted text of one uploaded file by id.',
      parameters: {
        type: 'object',
        properties: { fileId: { type: 'string' } },
        required: ['fileId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_fetch',
      description: 'Fetch a public web page and return its readable text. Use when the user gives a URL or asks about current information on a specific site.',
      parameters: {
        type: 'object',
        properties: { url: { type: 'string' } },
        required: ['url'],
        additionalProperties: false,
      },
    },
  },
];

function evaluateArithmetic(input) {
  const tokens = String(input).match(/\d+(?:\.\d+)?|[+\-*/%()]/g) || [];
  if (!tokens.length) throw new Error('Empty expression');
  let pos = 0;
  const peek = () => tokens[pos];
  function expr() {
    let value = term();
    while (peek() === '+' || peek() === '-') {
      const op = tokens[pos++];
      const rhs = term();
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  }
  function term() {
    let value = factor();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = tokens[pos++];
      const rhs = factor();
      if ((op === '/' || op === '%') && rhs === 0) throw new Error('Division by zero');
      value = op === '*' ? value * rhs : op === '/' ? value / rhs : value % rhs;
    }
    return value;
  }
  function factor() {
    const token = peek();
    if (token === '(') {
      pos += 1;
      const value = expr();
      if (peek() === ')') pos += 1;
      return value;
    }
    if (token === '-') {
      pos += 1;
      return -factor();
    }
    const num = Number(token);
    if (!Number.isFinite(num)) throw new Error('Invalid expression');
    pos += 1;
    return num;
  }
  const result = expr();
  if (pos !== tokens.length) throw new Error('Invalid expression');
  return result;
}

export async function executeTool({ name, args, userId, prefs, allowNetwork = true }) {
  try {
    switch (name) {
      case 'get_current_time': {
        const now = new Date();
        return {
          ok: true,
          label: 'Checked the current time',
          result: {
            iso: now.toISOString(),
            local: now.toLocaleString('en-ZA', { timeZone: process.env.EVA_TIMEZONE || 'Africa/Johannesburg' }),
            timezone: process.env.EVA_TIMEZONE || 'Africa/Johannesburg',
          },
        };
      }
      case 'calculate': {
        const value = evaluateArithmetic(args.expression || '');
        return { ok: true, label: `Calculated ${args.expression}`, result: { expression: args.expression, value } };
      }
      case 'memory_search': {
        if (!prefs.memoryEnabled || prefs.memoryPaused) {
          return { ok: false, label: 'Memory is paused', error: 'Memory collection is paused, so no memories are available.' };
        }
        const term = `%${String(args.query || '').slice(0, 120)}%`;
        const rows = await many(
          `select id, kind, title, content, importance from memories
            where user_id = $1 and (title ilike $2 or content ilike $2 or kind ilike $2)
            order by pinned desc, importance desc, updated_at desc limit 6`,
          [userId, term],
        );
        return {
          ok: true,
          label: `Searched memory for “${args.query}”`,
          result: rows.length ? rows : 'No matching memories.',
        };
      }
      case 'memory_save': {
        if (!prefs.memoryEnabled || prefs.memoryPaused) {
          return { ok: false, label: 'Memory is paused', error: 'Memory collection is paused, so nothing was saved.' };
        }
        const kind = ['fact', 'preference', 'project', 'decision', 'person', 'routine'].includes(args.kind) ? args.kind : 'fact';
        const id = uid();
        await q(
          `insert into memories (id, user_id, kind, title, content, importance) values ($1,$2,$3,$4,$5,$6)`,
          [id, userId, kind, String(args.title || 'Memory').slice(0, 140), String(args.content || '').slice(0, 2000), Math.min(5, Math.max(1, Number(args.importance) || 2))],
        );
        return { ok: true, label: `Remembered: ${args.title}`, result: { saved: true, id } };
      }
      case 'list_files': {
        const rows = await many('select id, name, mime, kind, size from files where user_id = $1 order by created_at desc limit 30', [userId]);
        return { ok: true, label: 'Listed your files', result: rows.length ? rows : 'No files uploaded.' };
      }
      case 'read_file': {
        const row = (await many('select id, name, extracted_text from files where user_id = $1 and id = $2', [userId, args.fileId]))[0];
        if (!row) return { ok: false, label: 'File not found', error: 'No such file for this user.' };
        if (!row.extracted_text) return { ok: false, label: 'No text available', error: 'This file has no extracted text (images need vision analysis).' };
        return {
          ok: true,
          label: `Read ${row.name}`,
          result: { name: row.name, text: row.extracted_text.slice(0, 8000) },
        };
      }
      case 'web_fetch': {
        if (!allowNetwork || !prefs.privacy?.allowToolNetwork) {
          return { ok: false, label: 'Network tool blocked', error: 'Network access for tools is disabled in privacy settings.' };
        }
        const res = await safeFetch(args.url, { headers: { 'user-agent': 'EVA-Companion/1.0 (+research)' } });
        if (!res.ok) return { ok: false, label: 'Fetch failed', error: `The page returned HTTP ${res.status}.` };
        const html = await res.text();
        const { title, text } = stripHtml(html);
        return {
          ok: true,
          label: `Read ${title || args.url}`,
          result: { url: args.url, title, text: text.slice(0, 12000), truncated: text.length > 12000 },
        };
      }
      default:
        return { ok: false, label: 'Unknown tool', error: `Tool “${name}” is not available.` };
    }
  } catch (err) {
    return { ok: false, label: `Tool ${name} failed`, error: err.message || 'Tool failed.' };
  }
}

/** Tool defs filtered by what the user currently allows. */
export function availableTools(prefs) {
  return TOOL_DEFS.filter((t) => {
    const name = t.function.name;
    if ((name === 'memory_search' || name === 'memory_save') && (!prefs.memoryEnabled || prefs.memoryPaused)) return false;
    if (name === 'web_fetch' && !prefs.privacy?.allowToolNetwork) return false;
    return true;
  });
}
