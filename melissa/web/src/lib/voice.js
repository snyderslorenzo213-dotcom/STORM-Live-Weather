import { cleanForSpeech } from './format.js';

const Recognition =
  typeof window !== 'undefined'
    ? window.SpeechRecognition || window.webkitSpeechRecognition
    : null;

export const speechRecognitionSupported = Boolean(Recognition);
export const speechSynthesisSupported =
  typeof window !== 'undefined' && 'speechSynthesis' in window;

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

let voicesPromise = null;

export function loadVoices() {
  if (!speechSynthesisSupported) return Promise.resolve([]);
  if (voicesPromise) return voicesPromise;

  voicesPromise = new Promise((resolve) => {
    const existing = window.speechSynthesis.getVoices();
    if (existing.length) {
      resolve(existing);
      return;
    }
    const timer = setTimeout(() => resolve(window.speechSynthesis.getVoices()), 1500);
    window.speechSynthesis.onvoiceschanged = () => {
      clearTimeout(timer);
      resolve(window.speechSynthesis.getVoices());
    };
  });

  return voicesPromise;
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
  const pool = matching.length ? matching : voices;
  const female = pool.filter((v) => FEMALE_HINTS.test(v.name));
  const southAfrican = (female.length ? female : pool).find((v) => /za/i.test(v.lang || ''));
  return southAfrican || female[0] || pool[0] || voices[0] || null;
}

export function speak(text, { voice, lang = 'en-ZA', rate = 1, pitch = 1, onStart, onEnd } = {}) {
  if (!speechSynthesisSupported) return false;
  const clean = cleanForSpeech(text);
  if (!clean) return false;

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  if (voice) utterance.voice = voice;
  utterance.lang = voice?.lang || lang;
  utterance.rate = rate;
  utterance.pitch = pitch;
  utterance.onstart = () => onStart?.();
  utterance.onend = () => onEnd?.();
  utterance.onerror = () => onEnd?.();
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeaking() {
  if (speechSynthesisSupported) window.speechSynthesis.cancel();
}

export function languageTag(language) {
  return language === 'af' || language === 'kaaps' ? 'af-ZA' : 'en-ZA';
}
