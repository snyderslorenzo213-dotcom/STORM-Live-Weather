// Deterministic reminder parsing, so reminders work instantly and offline
// without depending on the language model getting the time right.

const DAY_NAMES = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

function atTime(base, hours, minutes) {
  const d = new Date(base);
  d.setHours(hours, minutes, 0, 0);
  return d;
}

function cleanText(text) {
  return text
    .replace(
      /\b(today|tonight|tomorrow|the day after tomorrow|this (morning|afternoon|evening)|next week)\b/gi,
      ' '
    )
    .replace(/\b(on\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi, ' ')
    .replace(/\b(at|by|around|@)\s*\d{1,2}(:\d{2})?\s*(am|pm)?\b/gi, ' ')
    .replace(/\bin\s+\d{1,3}\s*(minutes?|mins?|hours?|hrs?|days?)\b/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,.\-–]+|[\s,.\-–]+$/g, '')
    .trim();
}

/**
 * Returns { text, dueAt } when the message clearly asks for a reminder,
 * otherwise null. Times are interpreted in the server's timezone
 * (Africa/Johannesburg, set by the environment).
 */
export function parseReminder(rawText, now = new Date()) {
  const input = String(rawText || '');
  if (!/\bremind\b/i.test(input)) return null;

  let body = input
    .replace(/^\s*(please\s+)?(can you\s+)?remind\s+me\s*(to|that|about)?\s*/i, '')
    .replace(/\s+please[.!?]*$/i, '')
    .trim();

  if (!body) return null;

  const due = new Date(now);
  let explicitDate = false;
  let explicitTime = false;

  if (/\bthe day after tomorrow\b/i.test(body)) {
    due.setDate(due.getDate() + 2);
    explicitDate = true;
  } else if (/\btomorrow\b/i.test(body)) {
    due.setDate(due.getDate() + 1);
    explicitDate = true;
  } else if (/\btoday\b/i.test(body) || /\btonight\b/i.test(body)) {
    explicitDate = true;
  }

  const weekday = body.match(
    /\b(?:on\s+|next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i
  );
  if (weekday) {
    const target = DAY_NAMES.indexOf(weekday[1].toLowerCase());
    let delta = (target - due.getDay() + 7) % 7;
    if (delta === 0) delta = 7;
    due.setDate(due.getDate() + delta);
    explicitDate = true;
  }

  const inMatch = body.match(
    /\bin\s+(\d{1,3})\s*(minutes?|mins?|hours?|hrs?|days?)\b/i
  );
  if (inMatch) {
    const amount = Number(inMatch[1]);
    const unit = inMatch[2].toLowerCase();
    if (unit.startsWith('min')) due.setTime(due.getTime() + amount * 60_000);
    else if (unit.startsWith('hour') || unit.startsWith('hr'))
      due.setTime(due.getTime() + amount * 3_600_000);
    else due.setTime(due.getTime() + amount * 86_400_000);
    return { text: cleanText(body) || 'Reminder', dueAt: due.toISOString() };
  }

  const timeMatch = body.match(
    /\b(?:at|by|around|@)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i
  );
  if (timeMatch) {
    let hours = Number(timeMatch[1]);
    const minutes = Number(timeMatch[2] || 0);
    const suffix = (timeMatch[3] || '').toLowerCase();
    if (suffix === 'pm' && hours < 12) hours += 12;
    if (suffix === 'am' && hours === 12) hours = 0;
    due.setHours(hours, minutes, 0, 0);
    explicitTime = true;
  } else if (/\btonight\b/i.test(body)) {
    due.setHours(19, 0, 0, 0);
    explicitTime = true;
  } else if (/\bthis morning\b/i.test(body) || /\bmorning\b/i.test(body)) {
    due.setHours(8, 0, 0, 0);
    explicitTime = true;
  } else if (/\bthis afternoon\b/i.test(body) || /\bafternoon\b/i.test(body)) {
    due.setHours(14, 0, 0, 0);
    explicitTime = true;
  } else if (/\bevening\b/i.test(body)) {
    due.setHours(18, 30, 0, 0);
    explicitTime = true;
  }

  if (!explicitTime) {
    // No time given: tomorrow morning if a day was named, otherwise an hour
    // from now rounded up to the next quarter hour.
    if (explicitDate) {
      due.setHours(9, 0, 0, 0);
    } else {
      const d = new Date(now.getTime() + 60 * 60_000);
      d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
      due.setTime(d.getTime());
    }
  }

  // "at 7am" said in the evening means tomorrow morning.
  if (!explicitDate && due.getTime() <= now.getTime()) {
    due.setDate(due.getDate() + 1);
  }

  if (due.getTime() <= now.getTime()) {
    due.setDate(due.getDate() + 1);
  }

  const text = cleanText(body);
  if (!text) return null;

  return { text: text.charAt(0).toUpperCase() + text.slice(1), dueAt: due.toISOString() };
}

/** Human phrasing for a reminder confirmation chip. */
export function describeDue(iso) {
  return new Intl.DateTimeFormat('en-ZA', {
    timeZone: 'Africa/Johannesburg',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}
