// Small local models drift from Afrikaans into Dutch. These are the handful of
// Dutch words that show up most often; correcting them makes Melissa's
// Afrikaans read naturally without changing her meaning.

const FIXES = [
  [/\bik\b/g, 'ek'],
  [/\bhet is\b/g, 'dit is'],
  [/\bfijn\b/g, 'lekker'],
  [/\bgoedemorgen\b/g, 'goeie môre'],
  [/\bgoedenavond\b/g, 'goeie naand'],
  [/\bmorgen(ochtend|avond)?\b/g, 'môre'],
  [/\blaten we\b/g, 'kom ons'],
  [/\bjij\b/g, 'jy'],
  [/\bje\b/g, 'jy'],
  [/\bniet\b/g, 'nie'],
  [/\bzijn\b/g, 'is'],
  [/\bmaken\b/g, 'maak'],
  [/\bvandaag\b/g, 'vandag'],
  [/\baltijd\b/g, 'altyd'],
  [/\bniets\b/g, 'niks'],
  [/\bbeetje\b/g, 'bietjie'],
  [/\bpraten\b/g, 'praat'],
  [/\bwerken\b/g, 'werk'],
  [/\bdenken\b/g, 'dink'],
  [/\bveel\b/g, 'baie'],
  [/\bwaarom\b/g, 'hoekom'],
  [/\bgewoon\b/g, 'net'],
  [/\bkunnen\b/g, 'kan'],
  [/\bwillen\b/g, 'wil'],
  [/\bmoeten\b/g, 'moet'],
  [/\bhebben\b/g, 'het'],
  [/\bworden\b/g, 'word'],
  [/\bzoals\b/g, 'soos'],
  [/\bomdat\b/g, 'want'],
  [/\bmaar\b/g, 'maar'],
];

function keepCase(original, replacement) {
  return /^[A-Z]/.test(original)
    ? replacement.charAt(0).toUpperCase() + replacement.slice(1)
    : replacement;
}

export function normaliseAfrikaans(text) {
  let out = String(text || '');
  for (const [pattern, replacement] of FIXES) {
    out = out.replace(pattern, (match) => keepCase(match, replacement));
  }
  return out;
}

/**
 * Applies the corrections while the reply is still streaming, so the user sees
 * clean Afrikaans rather than a jump at the end. Words are only emitted once
 * they are complete.
 */
export function createAfrikaansFixer() {
  let pending = '';
  return {
    push(token) {
      pending += token;
      const match = pending.match(/^([\s\S]*?[\s.,!?;:…])([^\s.,!?;:…]*)$/);
      if (!match) return '';
      pending = match[2];
      return normaliseAfrikaans(match[1]);
    },
    flush() {
      const rest = normaliseAfrikaans(pending);
      pending = '';
      return rest;
    },
  };
}
