export const TZ = 'Africa/Johannesburg';

export function timeOf(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-ZA', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

export function dayHeading(date = new Date()) {
  return new Intl.DateTimeFormat('en-ZA', {
    timeZone: TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(date);
}

export function shortDue(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  const now = new Date();
  const sameDay =
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(date) ===
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now);
  const tomorrow =
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(date) ===
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(
      new Date(now.getTime() + 86_400_000)
    );

  const time = timeOf(iso);
  if (sameDay) return `Today, ${time}`;
  if (tomorrow) return `Tomorrow, ${time}`;
  return `${new Intl.DateTimeFormat('en-ZA', {
    timeZone: TZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(date)}, ${time}`;
}

export function isOverdue(iso) {
  return Boolean(iso) && new Date(iso).getTime() < Date.now();
}

/** Strips markdown and emoji so spoken replies sound natural. */
export function cleanForSpeech(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*[-•*]\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/[—–]/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function localDateTimeInput(date = new Date(Date.now() + 3600_000)) {
  const pad = (n) => String(n).padStart(2, '0');
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}
