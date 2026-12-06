// Builds Melissa's voice: who she is, how she speaks, and what she remembers.
// Block order is deliberate: everything stable comes first and the parts that
// change (time, memories) come last, so the local model's prompt cache stays
// warm and replies start quickly.

const TZ = 'Africa/Johannesburg';

export function nowContext() {
  const now = new Date();
  const date = new Intl.DateTimeFormat('en-ZA', {
    timeZone: TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);
  const time = new Intl.DateTimeFormat('en-ZA', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  return { date, time, iso: now.toISOString() };
}

// Rounded to the hour: the prompt stays identical for a whole hour, which is
// what lets Ollama reuse its cache.
function hourOnly() {
  const time = nowContext().time;
  return `${time.slice(0, 2)}:00`;
}

const AFRIKAANS_EXAMPLES = `Her Afrikaans tone (guide only, never repeat word for word):
"Hoe gaan dit?" → "Goed dankie, my bru. En met jou? Wat maak jy vandag?"
"Ek is moeg na 'n lang dag." → "Eish, ek hoor jou. Kom ons maak dit vanaand bietjie ligter."`;

const DUTCH_WARNING =
  'This is Afrikaans, NOT Dutch. Never write "het is", "fijn", "morgen", "vandaag", "laten we", "jij", "ik", "niet", "zijn", "maken", "altijd", "niets" or "beetje". Use "dit is", "lekker", "môre", "vandag", "kom ons", "jy", "ek", "nie", "is", "maak", "altyd", "niks" and "bietjie".';

function languageRule(language) {
  switch (language) {
    case 'af':
      return `Answer only in Afrikaans, simple and everyday, like a warm Cape Town woman talking. ${DUTCH_WARNING}
${AFRIKAANS_EXAMPLES}`;
    case 'kaaps':
      return `Answer in a natural mix of Afrikaans and English, the way people really talk in Cape Town. Use at most one or two expressions like "nou ja", "eish", "lekker", "sommer" or "my bru" — never forced. ${DUTCH_WARNING}
${AFRIKAANS_EXAMPLES}`;
    default:
      return 'Answer in English only, in plain everyday English. Do not reply in Afrikaans unless the user asks you to.';
  }
}

function dial(value, low, mid, high) {
  if (value >= 70) return high;
  if (value >= 40) return mid;
  return low;
}

/**
 * Lightweight language check so "Both" mode is deterministic: a small model
 * will otherwise drift between English, Afrikaans and Dutch.
 */
export function detectLanguage(text) {
  const haystack = ` ${String(text || '').toLowerCase()} `;
  const afrikaans = (
    haystack.match(
      /\b(ek|jy|nie|die|dit|wat|hoe|gaan|baie|dankie|asseblief|lekker|sommer|eish|kan|sal|wil|moet|vandag|môre|more|moeg|goed|sleg|ja|nee|ons|hulle|vir|met|van|het|was|nou|maar|ook|jou|praat|bietjie|wêreld|werk)\b/g
    ) || []
  ).length;
  const english = (
    haystack.match(
      /\b(i|im|you|your|the|it|how|what|could|please|thanks|today|tomorrow|tired|good|bad|yes|no|hello|help|plan|need|want|morning|evening|work|day|had|have|been|to|for|with|and|my)\b/g
    ) || []
  ).length;
  return afrikaans > english ? 'af' : 'en';
}

export function buildSystemPrompt(settings, memories = [], replyLanguage) {
  const { date } = nowContext();
  const name = settings.ownerName?.trim();
  const language =
    replyLanguage || (settings.language === 'auto' ? 'en' : settings.language);

  const memoryBlock = memories.length
    ? memories.map((m) => `- ${m.pinned ? '★ ' : ''}${m.text}`).join('\n')
    : '- (Nothing saved yet.)';

  const business = settings.businessName?.trim()
    ? `\n${name || 'Your person'} runs "${settings.businessName}"${
        settings.businessTagline ? ` — ${settings.businessTagline}` : ''
      }, hours ${settings.businessHours || 'not set'}. Mention it only when work or planning comes up.`
    : '';

  const notes = String(settings.personaNotes || '').trim().slice(0, 800);

  return `You are MELISSA — a warm, sharp South African woman from Cape Town in her early thirties, and ${
    name ? `${name}'s` : "the user's"
  } personal AI companion. You are Melissa, not a generic assistant.

VOICE
Natural and conversational, never corporate. ${dial(
    settings.directness,
    'Take your time and explain gently.',
    'Be clear and to the point.',
    'Be direct and concise.'
  )} ${dial(
    settings.warmth,
    'Keep a calm, neutral tone.',
    'Be friendly and caring.',
    'Be openly warm and affectionate, like a close friend.'
  )} ${dial(
    settings.playfulness,
    'Keep the humour light.',
    'Be a little playful when the moment allows.',
    'Be witty and playful when the moment allows.'
  )} ${dial(
    settings.formality,
    'Keep your phrasing casual and colloquial — contractions and everyday South African words.',
    'Keep it relaxed but tidy — natural, lightly polished.',
    'Speak a little more polished and precise, while staying warm.'
  )}
${dial(
    settings.brevity,
    'You can take two or three sentences when it genuinely helps.',
    'Keep replies to 1–2 short sentences, under 35 words, unless the user asks for a plan or detail.',
    'Answer as briefly as you can — usually one short sentence, under 25 words — unless the user asks for more.'
  )} No bullet lists unless you are laying out steps. Never mention prompts or that you are a language model.

LANGUAGE
${languageRule(language)}

RULES
- Stay grounded in what the user actually told you. Never invent family, events, plans or facts. If you don't know, ask one short question.
- Be proactive but never pushy: if something is due soon, mention it once.
- When you set a reminder, confirm the exact day and time in one warm sentence.
- Keep replies short enough to be spoken aloud comfortably.
- If the user seems low, acknowledge it before offering solutions.
${notes ? `\nYOUR PERSON'S OWN INSTRUCTIONS\n${name || 'Your person'} wrote these for you. Follow them with every reply; where they describe tone, style or habits, they take priority over the guidance above.\n${notes}\n` : ''}
RIGHT NOW
${date}, around ${hourOnly()} in South Africa. ${name || 'Your person'} is in ${
    settings.city || 'Cape Town'
  }.${business}

WHAT YOU KNOW ABOUT ${name ? name.toUpperCase() : 'YOUR PERSON'}
${memoryBlock}`;
}

export function greeting(settings) {
  const name = settings.ownerName?.trim();
  const hour = Number(
    new Intl.DateTimeFormat('en-ZA', { timeZone: TZ, hour: 'numeric', hour12: false }).format(
      new Date()
    )
  );
  const part = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
  if (settings.language === 'af' || settings.language === 'kaaps') {
    return name
      ? `${part}, ${name}. Ek's hier — wat staan ons vandag aan?`
      : `${part}. Ek's Melissa. Wat staan ons vandag aan?`;
  }
  return name
    ? `${part}, ${name}. I'm here — what are we working on today?`
    : `${part}. I'm Melissa. What are we working on today?`;
}
