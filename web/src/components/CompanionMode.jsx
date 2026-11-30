import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Avatar from './Avatar';
import { useApp } from '../state/AppContext';
import { useVoice } from '../hooks/useVoice';
import { MicIcon, SendIcon, XIcon } from './Icons';

/** Full-screen companion presence: a large live avatar that listens and speaks. */
export default function CompanionMode({ onClose }) {
  const { prefs, toast } = useApp();
  const [caption, setCaption] = useState('');
  const voice = useVoice({
    settings: prefs?.voice,
    onFinal: (text) => setCaption((prev) => `${prev} ${text}`.trim()),
    onInterim: (text) => setCaption(text),
  });

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const state = voice.listening ? 'listening' : voice.speaking ? 'speaking' : 'idle';

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
        background: 'radial-gradient(900px 600px at 50% 12%, rgba(124,58,237,.28), transparent 60%), #04040a',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px 18px',
        gap: 12,
      }}
    >
      <button type="button" className="btn btn-icon btn-ghost" onClick={onClose} style={{ position: 'absolute', top: 18, right: 18 }} aria-label="Exit full screen">
        <XIcon />
      </button>

      <div style={{ textAlign: 'center' }}>
        <div className="eyebrow">Companion mode</div>
        <h2 className="h2" style={{ marginTop: 4 }}>{prefs?.evaName || 'EVA'}</h2>
      </div>

      <Avatar state={state} size={Math.min(420, typeof window !== 'undefined' ? window.innerWidth - 80 : 320)} appearance={prefs?.avatar} speakingLevel={voice.speaking ? 0.8 : voice.micLevel} />

      <div style={{ maxWidth: 560, width: '100%', textAlign: 'center' }}>
        <div className={`pill ${voice.listening ? 'ok' : voice.speaking ? 'info' : 'plain'}`} style={{ marginBottom: 10 }}>
          <span className="dot" /> {voice.listening ? 'Listening' : voice.speaking ? 'Speaking' : 'Present'}
        </div>
        <p className="small soft" style={{ minHeight: 22 }}>
          {caption || (voice.listening ? 'Go ahead — I am listening.' : 'Tap the microphone and speak to me.')}
        </p>
      </div>

      <div className="row" style={{ marginTop: 6 }}>
        <button
          type="button"
          className={`mic-btn ${voice.listening ? 'live' : ''}`}
          style={{ width: 64, height: 64, borderRadius: 20 }}
          onClick={voice.toggleListening}
          aria-label="Microphone"
        >
          <MicIcon />
        </button>
        <Link
          to="/eva"
          className="btn btn-primary btn-lg"
          onClick={() => {
            if (caption) toast('Your words are in the composer on the EVA screen.', 'ok');
          }}
        >
          <SendIcon size={16} /> Open conversation
        </Link>
      </div>

      {!voice.supported.stt ? <p className="tiny muted">Speech recognition needs Chrome/Edge, or the EVA Android app.</p> : null}
      {voice.error ? <p className="tiny" style={{ color: 'var(--warn)' }}>{voice.error}</p> : null}
    </div>
  );
}
