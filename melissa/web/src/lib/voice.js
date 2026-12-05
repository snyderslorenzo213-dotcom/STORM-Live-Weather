import { cleanForSpeech } from './format.js';

const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
const Recognition =
  typeof window !== 'undefined'
    ? window.SpeechRecognition || window.webkitSpeechRecognition
    : null;

export const speechRecognitionSupported = Boolean(Recognition);
export const speechSynthesisSupported = Boolean(
  synth && typeof window !== 'undefined' && typeof window.SpeechSynthesisUtterance === 'function'
);

/* ------------------------------------------------------------------ */
/* Voices                                                              */
/* ------------------------------------------------------------------ */

// Some Android browsers (Huawei's included) hand over their voice list late,
// and some never fire `voiceschanged` at all. Keep the last non-empty list and
// keep polling for a while instead of caching an empty result forever.
let cachedVoices = [];
const voiceSubscribers = new Set();
let voicePoll = null;

function readVoices() {
  if (!speechSynthesisSupported) return [];
  let list = [];
  try {
    list = synth.getVoices() || [];
  } catch {
    list = [];
  }
  if (list.length) cachedVoices = list;
  return list.length ? list : cachedVoices;
}

function notifyVoices() {
  const list = readVoices();
  if (!list.length) return;
  for (const cb of voiceSubscribers) cb(list);
}

export function getVoices() {
  return readVoices();
}

export function hasVoices() {
  return readVoices().length > 0;
}

export function watchVoices(callback) {
  voiceSubscribers.add(callback);
  callback(readVoices());
  if (!speechSynthesisSupported) return () => voiceSubscribers.delete(callback);

  if (!voicePoll) {
    let tries = 0;
    voicePoll = setInterval(() => {
      tries += 1;
      notifyVoices();
      if (tries >= 12) {
        clearInterval(voicePoll);
        voicePoll = null;
      }
    }, 500);
  }
  try {
    synth.addEventListener?.('voiceschanged', notifyVoices);
  } catch {
    /* older engines only expose the property */
  }

  return () => {
    voiceSubscribers.delete(callback);
    if (voiceSubscribers.size) return;
    try {
      synth.removeEventListener?.('voiceschanged', notifyVoices);
    } catch {
      /* ignore */
    }
    if (voicePoll) {
      clearInterval(voicePoll);
      voicePoll = null;
    }
  };
}

const FEMALE_HINTS =
  /female|woman|samantha|victoria|karen|moira|tessa|fiona|serena|zira|aria|jenny|nova|shimmer|ava|allison|susan|kate|google uk english female|google afrikaans/i;

export function pickVoice(voices, lang = 'en-ZA', preferredName = '') {
  if (!voices.length) return null;
  if (preferredName) {
    const exact = voices.find((v) => v.name === preferredName);
    if (exact) return exact;
  }
  const base = String(lang).toLowerCase().split('-')[0];
  const matching = voices.filter((v) => v.lang?.toLowerCase().startsWith(base));
  // A phone with no voice for this language is better served by the engine's
  // default than by an unrelated language reading the text aloud.
  if (!matching.length) return null;
  const female = matching.filter((v) => FEMALE_HINTS.test(v.name));
  const southAfrican = (female.length ? female : matching).find((v) => /za/i.test(v.lang || ''));
  return southAfrican || female[0] || matching[0] || null;
}

/* ------------------------------------------------------------------ */
/* Speech recognition                                                  */
/* ------------------------------------------------------------------ */

export function createRecognizer({
  lang = 'en-ZA',
  continuous = false,
  interimResults = true,
  onResult,
  onEnd,
  onError,
} = {}) {
  if (!Recognition) return null;
  const recognition = new Recognition();
  recognition.lang = lang;
  recognition.continuous = continuous;
  recognition.interimResults = interimResults;
  recognition.maxAlternatives = 1;

  recognition.onresult = (event) => {
    let finalText = '';
    let interimText = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      if (result.isFinal) finalText += result[0].transcript;
      else interimText += result[0].transcript;
    }
    onResult?.({ finalText: finalText.trim(), interimText: interimText.trim() });
  };
  recognition.onerror = (event) => onError?.(event.error || 'speech-error');
  recognition.onend = () => onEnd?.();

  return recognition;
}

/* ------------------------------------------------------------------ */
/* Speech output                                                       */
/* ------------------------------------------------------------------ */

// Android speech engines stop after roughly fifteen seconds and drop very long
// utterances, so speak in sentence-sized pieces. Keeps prosody natural.
export function splitForSpeech(text, max = 180) {
  const source = String(text || '').trim();
  if (!source) return [];
  const sentences = source.match(/[^.!?…]+[.!?…]+["')\]]*|\S[^.!?…]*$/g) || [source];
  const chunks = [];
  let current = '';

  const flush = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };

  for (const raw of sentences) {
    let sentence = raw.trim();
    if (!sentence) continue;

    if (sentence.length > max) {
      flush();
      let rest = sentence;
      while (rest.length > max) {
        let cut = rest.lastIndexOf(', ', max);
        if (cut < max * 0.4) cut = rest.lastIndexOf(' ', max);
        if (cut <= 0) cut = max;
        chunks.push(rest.slice(0, cut + 1).trim());
        rest = rest.slice(cut + 1).trim();
      }
      sentence = rest;
    }

    if (!sentence) continue;
    if ((current ? `${current} ${sentence}` : sentence).length > max) {
      flush();
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  flush();
  return chunks.length ? chunks : [source];
}

let session = null;

function clearWatchdog(state) {
  if (state.watchdog) {
    clearTimeout(state.watchdog);
    state.watchdog = null;
  }
}

function finish(state, reason = null) {
  if (session === state) session = null;
  clearWatchdog(state);
  state.opts.onEnd?.();
  if (reason) state.opts.onError?.(reason);
}

function armWatchdog(state) {
  clearWatchdog(state);
  // If the engine never starts (no installed voice, or the browser blocked
  // audio), clear the UI instead of leaving her stuck on "Speaking…".
  state.watchdog = setTimeout(() => {
    if (session !== state || state.started) return;
    // Some engines speak without ever firing `onstart` — don't cut them off.
    if (synth.speaking || synth.pending) return;
    finish(state, readVoices().length ? 'blocked' : 'no-voice');
  }, 4000);
}

function playChunk(state) {
  if (session !== state) return;
  const chunk = state.chunks[state.index];
  if (!chunk) {
    finish(state);
    return;
  }

  const { voice, lang, rate, pitch } = state.opts;
  const utterance = new SpeechSynthesisUtterance(chunk);
  if (voice) utterance.voice = voice;
  utterance.lang = voice?.lang || lang || 'en-ZA';
  utterance.rate = rate || 1;
  utterance.pitch = pitch || 1;

  utterance.onstart = () => {
    clearWatchdog(state);
    if (session !== state) return;
    if (!state.started) {
      state.started = true;
      state.opts.onStart?.();
    }
  };

  utterance.onend = () => {
    if (session !== state) return;
    state.index += 1;
    if (state.index < state.chunks.length) playChunk(state);
    else finish(state);
  };

  utterance.onerror = (event) => {
    if (session !== state) return;
    const error = event?.error || 'speech-error';
    if (error === 'interrupted' || error === 'canceled') {
      finish(state);
      return;
    }
    finish(state, error);
  };

  try {
    synth.speak(utterance);
    // Chrome on Android pauses the queue after a cancel; resume nudges it.
    synth.resume?.();
  } catch {
    finish(state, 'speak-failed');
  }
  armWatchdog(state);
}

/**
 * Speaks text. Returns { queued, reason } — `queued` only means the browser
 * accepted the utterance, so real failures arrive through onError.
 */
export function speak(
  text,
  { voice = null, lang = 'en-ZA', rate = 1, pitch = 1, onStart, onEnd, onError } = {}
) {
  if (!speechSynthesisSupported) return { queued: false, reason: 'unsupported' };
  const clean = cleanForSpeech(text);
  if (!clean) return { queued: false, reason: 'empty' };

  stopSpeaking();

  const state = {
    chunks: splitForSpeech(clean),
    index: 0,
    started: false,
    watchdog: null,
    opts: { voice, lang, rate, pitch, onStart, onEnd, onError },
  };
  session = state;

  // Chrome on Android silently drops an utterance queued in the same tick as
  // cancel(); a short delay is the documented workaround.
  setTimeout(() => playChunk(state), 60);
  armWatchdog(state);
  return { queued: true, reason: 'queued' };
}

export function stopSpeaking() {
  if (!speechSynthesisSupported) return;
  if (session) {
    clearWatchdog(session);
    session = null;
  }
  try {
    synth.cancel();
  } catch {
    /* ignore */
  }
}

export function voiceErrorMessage(reason) {
  switch (reason) {
    case 'unsupported':
      return "This browser can't speak. Try Chrome, or your phone's own screen reader.";
    case 'no-voice':
      return 'No speaking voice is installed on this phone. Add one in Settings → Accessibility → Text-to-speech.';
    case 'blocked':
      return 'Your phone blocked the voice. Tap the speaker once more, and check the site has sound permission.';
    case 'not-allowed':
      return 'Your phone blocked the voice. Tap the speaker again, and check this site’s sound permission.';
    case 'network':
      return "Your phone's speech service isn't reachable. Check your connection, or type instead.";
    case 'language-not-supported':
      return "Your phone's speech engine doesn't support this language. Switch to English, or type instead.";
    case 'audio-capture':
      return 'No microphone was found. Check that no other app is using it.';
    case 'empty':
      return 'There was nothing to read out.';
    default:
      return 'The voice had a hiccup. Tap the speaker to try again.';
  }
}

export function languageTag(language) {
  return language === 'af' || language === 'kaaps' ? 'af-ZA' : 'en-ZA';
}
