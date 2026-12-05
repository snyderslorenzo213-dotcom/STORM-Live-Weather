// The memory book: explicit "remember this" captures plus quiet extraction of
// durable facts from conversations. Extraction is deliberately conservative —
// a wrong memory is worse than a missing one.

import { complete } from './ai.js';
import { q } from './db.js';

const EXPLICIT_RE =
  /^\s*(?:please\s+)?(?:remember|onthou)\s+(?:that\s+|dat\s+)?(.{4,240}?)[.!]?\s*$/i;

const CATEGORY_RULES = [
  [/birthday|anniversary|family|mom|mum|dad|sister|brother|wife|husband|partner|child|son|daughter|friend/i, 'person'],
  [/like|love|prefer|favourite|favorite|hate|dislike|enjoy/i, 'preference'],
  [/every day|daily|routine|usually|always|never|wake up|bedtime/i, 'routine'],
  [/goal|want to|dream|plan to|saving up|working towards/i, 'goal'],
  [/work|job|business|client|boss|office|meeting|shift|company/i, 'work'],
  [/health|doctor|medication|allergy|gym|fitness|sleep|anxious|stress/i, 'health'],
];

const STOPWORDS = new Set(
  `the a an and or but i im you your my me is are was were to for with of in on at it that this be been have has had do does did not dont very really just about from so if when what how also her his their they he she we us our can will would should could there here then than them into out up down over under again more most some any all no yes
  af en ek jy nie die dit wat van vir met het was maar ook baie kan sal wil moet my jou ons hulle en of om te op aan deur dan nou net al nog weer graag`.split(
    /\s+/
  )
);

function categorise(text) {
  for (const [re, category] of CATEGORY_RULES) {
    if (re.test(text)) return category;
  }
  return 'fact';
}

export function normalise(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stem(word) {
  return word.slice(0, 5);
}

function contentWords(text) {
  return normalise(text)
    .split(' ')
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));
}

/** True when the memory's own words appear in what the user actually said. */
export function isGrounded(memoryText, sourceText) {
  const source = new Set(contentWords(sourceText).map(stem));
  const words = contentWords(memoryText);
  if (!words.length) return false;
  const hits = words.filter((word) => source.has(stem(word))).length;
  return hits / words.length >= 0.6;
}

function similar(a, b) {
  const left = new Set(contentWords(a).map(stem));
  const right = new Set(contentWords(b).map(stem));
  if (!left.size || !right.size) return false;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / Math.min(left.size, right.size) >= 0.7;
}

export function detectExplicitMemory(userText) {
  const match = String(userText || '').match(EXPLICIT_RE);
  if (!match) return null;
  const text = match[1].trim();
  if (text.length < 4) return null;
  const capitalised = text.charAt(0).toUpperCase() + text.slice(1);
  return { text: capitalised, category: categorise(text) };
}

export async function addMemory(text, category = 'fact', source = 'manual') {
  const clean = String(text || '').trim();
  if (!clean) return null;

  const { rows: existing } = await q('select id, text from memories');
  const duplicate = existing.find((memory) => similar(memory.text, clean));
  if (duplicate) return { ...duplicate, duplicate: true };

  const { rows } = await q(
    'insert into memories (text, category, source) values ($1, $2, $3) returning *',
    [clean, category, source]
  );
  return rows[0];
}

/**
 * Pulls stable personal facts out of recent user messages.
 * Returns the number of new memories saved.
 */
export async function extractMemories(text) {
  if (!text || text.trim().length < 20) return 0;

  let parsed;
  try {
    const raw = await complete(
      [
        {
          role: 'system',
          content: `You maintain the memory book of a personal assistant. From the user's own messages, extract facts that are worth remembering long-term: people in their life, preferences, routines, goals, work, health, important dates.
Return ONLY a JSON array of objects like [{"text":"...","category":"person|preference|routine|goal|work|health|other"}]. Return [] if there is nothing worth remembering.
Strict rules:
- Only facts the USER explicitly stated about themselves. Copy their wording where you can.
- Never infer, guess or generalise. Never write about Melissa or the assistant.
- Ignore small talk, questions and anything the assistant said.
- Maximum 3 items, each under 140 characters.`,
        },
        { role: 'user', content: text.slice(0, 4000) },
      ],
      { format: 'json', numPredict: 240, temperature: 0.15, timeout: 40000 }
    );
    parsed = JSON.parse(raw);
  } catch {
    return 0;
  }

  const parsedItems = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.memories)
      ? parsed.memories
      : parsed?.text
        ? [parsed]
        : Object.entries(parsed || {})
            .filter(([, category]) => typeof category === 'string')
            .map(([text, category]) => ({ text, category }));
  const items = parsedItems.slice(0, 3);
  const questionLike =
    /^\s*(what|how|why|when|who|where|do|did|can|could|should|is|are|will|would|het|hoe|wat|waarom|wanneer|wie|waar|kan|sal)\b/i;
  let saved = 0;
  for (const item of items) {
    const memoryText = typeof item === 'string' ? item : item?.text;
    if (!memoryText || String(memoryText).trim().length < 4) continue;
    if (/melissa|assistant/i.test(memoryText)) continue;
    if (questionLike.test(memoryText) || /\?\s*$/.test(memoryText)) continue;
    if (contentWords(memoryText).length < 2) continue;
    if (!isGrounded(String(memoryText), text)) continue;

    const category =
      typeof item?.category === 'string' && item.category.trim()
        ? item.category.trim().toLowerCase()
        : categorise(String(memoryText));
    const result = await addMemory(String(memoryText), category, 'auto');
    if (result && !result.duplicate) saved += 1;
  }
  return saved;
}
