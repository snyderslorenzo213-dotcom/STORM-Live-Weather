import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const FEMALE_HINTS =
  /(female|woman|samantha|victoria|karen|moira|tessa|serena|aria|jenny|zira|susan|allison|ava|sonia|libby|natasha|af_|google uk english female)/i;

/**
 * Voice interface: browser speech synthesis + speech recognition, an input
 * level meter, and helpers for Whisper/Piper-compatible server engines.
 */
export function useVoice({ settings, onFinal, onInterim }) {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
  const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
  // The Android shell exposes a native speech bridge (SpeechRecognizer + TextToSpeech).
  const native = typeof window !== 'undefined' ? window.EvaNative : null;

  const [voices, setVoices] = useState([]);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [error, setError] = useState(null);

  const settingsRef = useRef(settings || {});
  settingsRef.current = settings || {};
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;
  const onInterimRef = useRef(onInterim);
  onInterimRef.current = onInterim;

  const recRef = useRef(null);
  const startRef = useRef(null);
  const stopRequestedRef = useRef(false);
  const speakingRef = useRef(false);
  const meterRef = useRef({ ctx: null, stream: null, raf: null });

  useEffect(() => {
    speakingRef.current = speaking;
  }, [speaking]);

  useEffect(() => {
    if (!synth) return undefined;
    const load = () => setVoices(synth.getVoices() || []);
    load();
    synth.addEventListener?.('voiceschanged', load);
    return () => synth.removeEventListener?.('voiceschanged', load);
  }, [synth]);

  useEffect(() => {
    if (!native) return undefined;
    const handler = (event) => {
      const detail = event.detail || {};
      if (detail.type === 'final') onFinalRef.current?.(detail.text || '');
      else if (detail.type === 'interim') onInterimRef.current?.(detail.text || '');
      else if (detail.type === 'started') setListening(true);
      else if (detail.type === 'end') {
        setSpeaking(false);
        setListening(false);
      } else if (detail.type === 'error') {
        setError(detail.text || 'Native speech error.');
        setListening(false);
      }
    };
    window.addEventListener('eva:native-speech', handler);
    return () => window.removeEventListener('eva:native-speech', handler);
  }, [native]);

  const selectedVoice = useMemo(() => {
    const s = settings || {};
    if (s.voiceName) {
      const exact = voices.find((v) => v.name === s.voiceName);
      if (exact) return exact;
    }
    const lang = (s.lang || 'en-GB').toLowerCase();
    const byLang = voices.filter((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2)));
    const female = byLang.filter((v) => FEMALE_HINTS.test(v.name));
    return female[0] || byLang[0] || voices[0] || null;
  }, [voices, settings]);

  const cancel = useCallback(() => {
    if (native?.stopSpeaking) {
      try {
        native.stopSpeaking();
      } catch {
        /* ignore */
      }
    }
    if (synth) {
      synth.cancel();
      setSpeaking(false);
    }
  }, [synth, native]);

  const speak = useCallback(
    (text, { onEnd } = {}) => {
      const s = settingsRef.current;
      if (!text || s.muted) return false;
      const clean = String(text)
        .replace(/```[\s\S]*?```/g, ' code block ')
        .replace(/\[(.*?)\]\((.*?)\)/g, '$1')
        .replace(/[*_#>`]/g, '')
        .slice(0, 4000);
      if (native?.speak) {
        try {
          native.speak(clean);
          setSpeaking(true);
          return true;
        } catch {
          /* fall back to the browser voice */
        }
      }
      if (!synth) return false;
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.lang = s.lang || 'en-GB';
      utterance.rate = Number(s.rate) || 1;
      utterance.pitch = Number(s.pitch) || 1;
      utterance.volume = s.volume === undefined ? 1 : Number(s.volume);
      if (selectedVoice) utterance.voice = selectedVoice;
      utterance.onstart = () => setSpeaking(true);
      utterance.onend = () => {
        setSpeaking(false);
        onEnd?.();
      };
      utterance.onerror = () => {
        setSpeaking(false);
        onEnd?.();
      };
      synth.speak(utterance);
      return true;
    },
    [synth, selectedVoice, native],
  );

  const startMeter = useCallback(async () => {
    if (meterRef.current.raf) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      meterRef.current = { ctx, stream, analyser, raf: 0 };
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        setMicLevel(Math.min(1, rms * 3.4));
        meterRef.current.raf = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      setError('Microphone permission was not granted.');
    }
  }, []);

  const stopMeter = useCallback(() => {
    const m = meterRef.current;
    if (m.raf) cancelAnimationFrame(m.raf);
    m.stream?.getTracks().forEach((t) => t.stop());
    m.ctx?.close?.();
    meterRef.current = { ctx: null, stream: null, raf: null };
    setMicLevel(0);
  }, []);

  const startListening = useCallback(() => {
    if (native?.startListening) {
      try {
        native.startListening();
        setListening(true);
        setError(null);
        return true;
      } catch {
        setError('The Android speech service could not start.');
        return false;
      }
    }
    if (!SR) {
      setError('Speech recognition is not available in this browser. Chrome or Edge is recommended.');
      return false;
    }
    if (recRef.current) return true;
    stopRequestedRef.current = false;
    const rec = new SR();
    rec.lang = settingsRef.current.lang || 'en-GB';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (event) => {
      let finalText = '';
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) finalText += result[0].transcript;
        else interim += result[0].transcript;
      }
      if (finalText) onFinalRef.current?.(finalText.trim());
      if (interim) onInterimRef.current?.(interim);
    };
    rec.onerror = (event) => {
      if (event.error !== 'no-speech' && event.error !== 'aborted') setError(`Speech recognition: ${event.error}`);
    };
    rec.onend = () => {
      setListening(false);
      recRef.current = null;
      if (!stopRequestedRef.current && settingsRef.current.handsFree) {
        setTimeout(() => {
          if (!stopRequestedRef.current && !speakingRef.current) startRef.current?.();
        }, 400);
      }
    };
    try {
      rec.start();
    } catch {
      setError('Could not start the microphone.');
      return false;
    }
    recRef.current = rec;
    setListening(true);
    setError(null);
    startMeter();
    return true;
  }, [SR, startMeter, native]);
  startRef.current = startListening;

  const stopListening = useCallback(() => {
    stopRequestedRef.current = true;
    if (native?.stopListening) {
      try {
        native.stopListening();
      } catch {
        /* ignore */
      }
    }
    try {
      recRef.current?.stop();
    } catch {
      /* already stopped */
    }
    recRef.current = null;
    setListening(false);
    stopMeter();
  }, [stopMeter, native]);

  const toggleListening = useCallback(() => {
    if (recRef.current) stopListening();
    else startListening();
  }, [startListening, stopListening]);

  useEffect(
    () => () => {
      stopRequestedRef.current = true;
      try {
        recRef.current?.stop();
      } catch {
        /* ignore */
      }
      synth?.cancel();
      const m = meterRef.current;
      if (m.raf) cancelAnimationFrame(m.raf);
      m.stream?.getTracks().forEach((t) => t.stop());
      m.ctx?.close?.();
    },
    [synth],
  );

  const transcribeBlob = useCallback(async (blob) => {
    const form = new FormData();
    form.append('audio', blob, 'speech.webm');
    const res = await fetch('/api/voice/transcribe', {
      method: 'POST',
      headers: { 'x-eva-client': 'web' },
      credentials: 'include',
      body: form,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error?.message || 'Transcription failed.');
    return json.text || '';
  }, []);

  const speakServer = useCallback(async (text) => {
    const res = await fetch('/api/voice/speak', {
      method: 'POST',
      headers: { 'x-eva-client': 'web', 'content-type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      throw new Error(json?.error?.message || 'Speech generation failed.');
    }
    const blob = await res.blob();
    const audio = new Audio(URL.createObjectURL(blob));
    audio.volume = settingsRef.current.volume === undefined ? 1 : Number(settingsRef.current.volume);
    setSpeaking(true);
    audio.onended = () => setSpeaking(false);
    await audio.play();
    return true;
  }, []);

  return {
    supported: { tts: !!synth || !!native?.speak, stt: !!SR || !!native?.startListening },
    voices,
    selectedVoice,
    speaking,
    listening,
    micLevel,
    error,
    setError,
    speak,
    cancel,
    startListening,
    stopListening,
    toggleListening,
    transcribeBlob,
    speakServer,
  };
}
