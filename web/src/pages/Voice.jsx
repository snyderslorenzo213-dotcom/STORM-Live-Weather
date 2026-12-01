import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useApp } from '../state/AppContext';
import { useVoice } from '../hooks/useVoice';
import Avatar from '../components/Avatar';
import { Field, Toggle } from '../components/UI';
import { AlertIcon, MicIcon, PlayIcon, StopIcon, VolumeIcon, WaveIcon } from '../components/Icons';

const ACCENTS = [
  { label: 'South African English (default)', lang: 'en-ZA' },
  { label: 'Afrikaans', lang: 'af-ZA' },
  { label: 'British', lang: 'en-GB' },
  { label: 'American', lang: 'en-US' },
  { label: 'Australian', lang: 'en-AU' },
];

export default function Voice() {
  const { prefs, updatePrefs, toast } = useApp();
  const [engines, setEngines] = useState(null);
  const [integrations, setIntegrations] = useState({});
  const [testText, setTestText] = useState('Hello, I am EVA. I can hear you and speak with you.');
  const [transcript, setTranscript] = useState('');
  const [recording, setRecording] = useState(false);
  const [whisperText, setWhisperText] = useState('');
  const [forms, setForms] = useState({
    whisper: { baseUrl: '', apiKey: '', model: '' },
    piper: { baseUrl: '' },
    azure: { region: 'southafricanorth', apiKey: '', voice: 'en-ZA-LeahNeural' },
  });
  const [preview, setPreview] = useState(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);

  const voice = useVoice({ settings: prefs?.voice, onFinal: (text) => setTranscript((prev) => `${prev} ${text}`.trim()) });

  useEffect(() => {
    api.get('/voice/engines').then(setEngines).catch(() => {});
    api
      .get('/providers/integrations')
      .then((d) => {
        const map = Object.fromEntries(d.integrations.map((i) => [i.kind, i]));
        setIntegrations(map);
        setForms((prev) => ({
          whisper: { ...prev.whisper, baseUrl: map.whisper?.baseUrl || '' },
          piper: { ...prev.piper, baseUrl: map.piper?.baseUrl || '' },
          azure: {
            ...prev.azure,
            region: map.azure?.region || prev.azure.region,
            voice: map.azure?.voice || prev.azure.voice,
          },
        }));
      })
      .catch(() => {});
  }, []);

  const setVoice = async (patch) => {
    try {
      await updatePrefs({ voice: patch });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const langPrefix = (prefs?.voice?.lang || 'en-GB').slice(0, 2);
  const voices = voice.voices
    .filter((v) => v.lang.toLowerCase().startsWith(langPrefix))
    .sort((a, b) => a.name.localeCompare(b.name));

  const saveIntegration = async (kind) => {
    try {
      const payload = kind === 'azure' ? { ...forms.azure, apiKey: forms.azure.apiKey.trim() } : forms[kind];
      await api.put(`/providers/integrations/${kind}`, payload);
      // Saving an Azure voice makes it EVA's engine; it is only "operational"
      // once a preview has actually been heard.
      if (kind === 'azure') await updatePrefs({ voice: { engine: 'azure' } });
      const d = await api.get('/providers/integrations');
      setIntegrations(Object.fromEntries(d.integrations.map((i) => [i.kind, i])));
      if (kind === 'azure') await voice.refreshEngines();
      toast(`${kind === 'whisper' ? 'Whisper' : kind === 'piper' ? 'Piper' : 'Azure voice'} settings saved.`, 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  // Speak straight through the server so the saved key is tested, not whatever
  // engine the automatic choice happens to resolve to.
  const testAzure = async () => {
    try {
      await voice.speakServer(testText);
      setPreview({ at: new Date().toLocaleTimeString(), mode: 'Azure Speech' });
      toast('Azure voice played — EVA is speaking with the South African neural voice.', 'ok');
    } catch (err) {
      setPreview(null);
      toast(err.message, 'error');
    }
  };

  const saVoice = voice.voices.find((v) => v.lang.toLowerCase().replace('_', '-') === 'en-ZA');
  const azureReady = !!(integrations.azure?.configured || voice.serverEngines?.azure?.configured);
  const enginePref = prefs?.voice?.engine || 'auto';
  const activeEngine =
    enginePref === 'azure'
      ? 'Azure Speech'
      : enginePref === 'piper'
        ? 'Piper server'
        : enginePref === 'browser'
          ? 'Device voice'
          : voice.serverEngines?.azure?.configured
            ? 'Azure Speech'
            : voice.serverEngines?.piper?.configured
              ? 'Piper server'
              : 'Device voice';

  const previewVoice = () => {
    const mode = activeEngine;
    voice.speak(testText, { onEnd: () => setPreview({ at: new Date().toLocaleTimeString(), mode }) });
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        try {
          const text = await voice.transcribeBlob(blob);
          setWhisperText(text || '(no speech detected)');
        } catch (err) {
          toast(err.message, 'error');
        }
      };
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
      setTimeout(() => {
        if (recorderRef.current) {
          recorderRef.current.stop();
          recorderRef.current = null;
          setRecording(false);
        }
      }, 6000);
    } catch {
      toast('Microphone permission was not granted.', 'error');
    }
  };

  const testPiper = async () => {
    try {
      await voice.speakServer(testText);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const muted = prefs?.voice?.muted;

  return (
    <div className="page stack">
      <div>
        <h2 className="h2">Voice</h2>
        <p className="muted small">
          Choose how EVA sounds and how she hears you. The browser engine works immediately; Whisper and Piper servers are optional.
        </p>
      </div>

      <div className="grid grid-2">
        <div className="panel panel-pad">
          <div className="panel-head">
            <h3>Preview</h3>
            <div className="spacer" />
            <span className={`pill ${voice.speaking ? 'info' : 'plain'}`}>
              <span className="dot" /> {voice.speaking ? 'Speaking' : voice.listening ? 'Listening' : 'Idle'}
            </span>
          </div>
          <div style={{ display: 'grid', placeItems: 'center', padding: '6px 0 14px' }}>
            <Avatar
              state={voice.listening ? 'listening' : voice.speaking ? 'speaking' : 'idle'}
              size={200}
              appearance={prefs?.avatar}
              speakingLevel={voice.speaking ? 0.75 : voice.listening ? voice.micLevel : 0}
            />
          </div>
          <textarea className="textarea" value={testText} onChange={(e) => setTestText(e.target.value)} rows={2} />
          <div className="row" style={{ marginTop: 10 }}>
            <button type="button" className="btn btn-primary" onClick={previewVoice} disabled={muted}>
              <PlayIcon size={14} /> Preview voice
            </button>
            <button type="button" className="btn" onClick={voice.cancel} disabled={!voice.speaking}>Stop</button>
            <button type="button" className="btn" onClick={testPiper} disabled={!integrations.piper?.configured} title={integrations.piper?.configured ? 'Use the Piper server' : 'Configure Piper below'}>
              <WaveIcon size={14} /> Test Piper
            </button>
          </div>
          {!voice.supported.tts ? <div className="notice warn" style={{ marginTop: 10 }}>This browser has no speech synthesis. Try Chrome or Edge.</div> : null}
        </div>

        <div className="panel panel-pad">
          <div className="panel-head">
            <h3>Voice & accent</h3>
          </div>
          <div className="stack">
            <Field label="Accent" hint="Changes the speech-recognition language and the preferred voice.">
              <select
                className="select"
                value={prefs?.voice?.lang || 'en-GB'}
                onChange={(e) => {
                  const accent = ACCENTS.find((a) => a.lang === e.target.value);
                  setVoice({ lang: e.target.value, accent: accent?.label || 'Custom', voiceName: '' });
                }}
              >
                {ACCENTS.map((a) => (
                  <option key={a.lang} value={a.lang}>{a.label}</option>
                ))}
              </select>
            </Field>

            <Field label="Engine" hint="Automatic uses a configured server voice for authentic South African voices, otherwise the device voice.">
              <select className="select" value={prefs?.voice?.engine || 'auto'} onChange={(e) => setVoice({ engine: e.target.value })}>
                <option value="auto">Automatic</option>
                <option value="browser">Device voice</option>
                <option value="azure">Azure Speech</option>
                <option value="piper">Piper server</option>
              </select>
            </Field>

            <Field label="Voice" hint={voices.length ? `${voices.length} voices available for this language.` : 'The browser did not report voices for this language yet.'}>
              <select className="select" value={prefs?.voice?.voiceName || ''} onChange={(e) => setVoice({ voiceName: e.target.value })}>
                <option value="">Automatic (prefer a South African female voice)</option>
                {voices.map((v) => (
                  <option key={v.name} value={v.name}>{v.name} · {v.lang}</option>
                ))}
              </select>
            </Field>

            <Field label={`Speed · ${Number(prefs?.voice?.rate || 1).toFixed(2)}×`}>
              <input type="range" className="slider" min="0.5" max="2" step="0.05" value={prefs?.voice?.rate || 1} onChange={(e) => setVoice({ rate: Number(e.target.value) })} />
            </Field>
            <Field label={`Pitch · ${Number(prefs?.voice?.pitch || 1).toFixed(2)}`}>
              <input type="range" className="slider" min="0.5" max="2" step="0.05" value={prefs?.voice?.pitch || 1} onChange={(e) => setVoice({ pitch: Number(e.target.value) })} />
            </Field>
            <Field label={`Speaker volume · ${Math.round((prefs?.voice?.volume ?? 1) * 100)}%`}>
              <div className="row">
                <VolumeIcon size={16} style={{ color: 'var(--muted)' }} />
                <input type="range" className="slider" min="0" max="1" step="0.05" value={prefs?.voice?.volume ?? 1} onChange={(e) => setVoice({ volume: Number(e.target.value) })} />
              </div>
            </Field>
            <div className="divider" />
            <Toggle checked={!muted} onChange={(v) => { setVoice({ muted: !v }); if (!v) voice.cancel(); }} label="Spoken replies" hint="When off, EVA stays silent but still writes." />
            <Toggle checked={prefs?.voice?.pushToTalk} onChange={(v) => setVoice({ pushToTalk: v })} label="Push to talk" hint="Tap the microphone to start and stop. Nothing is recorded without your tap." />
            <Toggle checked={prefs?.voice?.handsFree} onChange={(v) => { setVoice({ handsFree: v }); if (v) voice.startListening(); else voice.stopListening(); }} label="Hands-free listening" hint="Keeps the microphone open for conversation. Android will show its microphone indicator." />
          </div>
        </div>
      </div>

      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>Voice identity &amp; status</h3>
          <div className="spacer" />
          <span className={`pill ${prefs?.voice?.lang === 'en-ZA' ? 'ok' : 'plain'}`}>
            {prefs?.voice?.lang === 'en-ZA' ? 'South African English default' : prefs?.voice?.accent || 'Custom accent'}
          </span>
        </div>
        <div className="stack-sm">
          <div className="tiny muted">
            Device South African voice: {saVoice ? `${saVoice.name} · installed` : 'not installed — EVA falls back to another English voice'}
          </div>
          <div className="tiny muted">
            Azure Speech: {voice.serverEngines?.azure?.configured ? `configured${voice.serverEngines.azure.region ? ` · ${voice.serverEngines.azure.region}` : ''}` : 'not configured'} · en-ZA Leah, af-ZA Adri
          </div>
          <div className="tiny muted">Piper server: {voice.serverEngines?.piper?.configured ? 'configured' : 'not configured'}</div>
          {preview ? (
            <div className="notice ok small">Preview played with {preview.mode} at {preview.at}. The voice is operational for this session.</div>
          ) : (
            <div className="notice small">Not tested yet. A voice counts as operational only after you hear it here.</div>
          )}
          {voice.error ? <div className="notice warn small">{voice.error}</div> : null}
          <p className="tiny muted" style={{ margin: 0 }}>
            No provider ships a dedicated Cape Coloured voice. Azure's South African English and Afrikaans neural voices are the closest
            authentic match; the device voice depends on what this phone or browser has installed.
          </p>
        </div>
      </div>

      <div className="grid grid-2">
        <div className="panel panel-pad">
          <div className="panel-head">
            <h3>Speech recognition</h3>
            <div className="spacer" />
            <span className={`pill ${voice.supported.stt ? 'ok' : 'bad'}`}>{voice.supported.stt ? 'Browser ready' : 'Unsupported browser'}</span>
          </div>
          <p className="small muted" style={{ marginBottom: 10 }}>
            Uses the browser speech engine. EVA never listens until you press start.
          </p>
          <div className="row">
            <button type="button" className={`mic-btn ${voice.listening ? 'live' : ''}`} onClick={voice.toggleListening} aria-label="Microphone">
              <MicIcon />
            </button>
            <button type="button" className="btn" onClick={() => voice.startListening()} disabled={voice.listening}>Start listening</button>
            <button type="button" className="btn" onClick={() => { voice.stopListening(); }} disabled={!voice.listening}>Stop</button>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <span className="meter" style={{ flex: 1 }}>
              <span style={{ width: `${Math.round(voice.micLevel * 100)}%` }} />
            </span>
            <span className="tiny muted">input level</span>
          </div>
          <div className="field" style={{ marginTop: 12 }}>
            <label>Transcript</label>
            <textarea className="textarea" rows={3} value={transcript} onChange={(e) => setTranscript(e.target.value)} placeholder="What EVA heard will appear here." />
          </div>
          {voice.error ? <div className="notice warn" style={{ marginTop: 10 }}>{voice.error}</div> : null}
        </div>

        <div className="panel panel-pad">
          <div className="panel-head">
            <h3>Whisper-compatible recognition</h3>
            <div className="spacer" />
            <span className={`pill ${integrations.whisper?.configured ? 'ok' : 'plain'}`}>
              {integrations.whisper?.configured ? 'Configured' : 'Optional'}
            </span>
          </div>
          <p className="small muted" style={{ marginBottom: 10 }}>
            Point EVA at any OpenAI-compatible <code>/v1/audio/transcriptions</code> server (faster-whisper, whisper.cpp HTTP, or a hosted endpoint).
          </p>
          <div className="stack-sm">
            <Field label="Server base URL" hint="Example: http://192.168.1.20:9000/v1">
              <input className="input" value={forms.whisper.baseUrl} onChange={(e) => setForms({ ...forms, whisper: { ...forms.whisper, baseUrl: e.target.value } })} placeholder="http://host:9000/v1" />
            </Field>
            <Field label="API key" hint={integrations.whisper?.preview ? `Saved key ${integrations.whisper.preview}` : 'Only needed if your server requires one.'}>
              <input className="input" type="password" value={forms.whisper.apiKey} onChange={(e) => setForms({ ...forms, whisper: { ...forms.whisper, apiKey: e.target.value } })} placeholder="Optional" autoComplete="off" />
            </Field>
            <Field label="Model">
              <input className="input" value={forms.whisper.model} onChange={(e) => setForms({ ...forms, whisper: { ...forms.whisper, model: e.target.value } })} placeholder="whisper-1" />
            </Field>
            <div className="row">
              <button type="button" className="btn" onClick={() => saveIntegration('whisper')}>Save server</button>
              <button type="button" className="btn" onClick={recording ? undefined : startRecording} disabled={!integrations.whisper?.configured || recording}>
                {recording ? 'Recording…' : 'Record 6s & transcribe'}
              </button>
            </div>
            {whisperText ? <div className="notice ok small">{whisperText}</div> : null}
            {!integrations.whisper?.configured ? (
              <div className="notice">
                <AlertIcon size={16} /> No Whisper server configured — the browser engine above is used for chat.
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>Azure Speech — South African voices</h3>
          <div className="spacer" />
          <span className={`pill ${azureReady ? 'ok' : 'plain'}`}>{azureReady ? 'Configured' : 'Optional'}</span>
        </div>
        <p className="small muted" style={{ marginBottom: 10 }}>
          en-ZA-LeahNeural (South African English) and af-ZA-AdriNeural (Afrikaans). Add the key and region of an Azure Speech resource.
        </p>

        <div className="grid grid-2">
          <Field label="Region" hint="For example: southafricanorth">
            <input
              className="input"
              value={forms.azure.region}
              onChange={(e) => setForms({ ...forms, azure: { ...forms.azure, region: e.target.value } })}
              placeholder="southafricanorth"
            />
          </Field>
          <Field label="Subscription key" hint={integrations.azure?.preview ? `Saved key ${integrations.azure.preview}` : 'Not configured'}>
            <input
              className="input"
              type="password"
              value={forms.azure.apiKey}
              onChange={(e) => setForms({ ...forms, azure: { ...forms.azure, apiKey: e.target.value } })}
              placeholder="Paste key"
              autoComplete="off"
            />
          </Field>
          <Field label="Voice">
            <select
              className="select"
              value={forms.azure.voice}
              onChange={(e) => setForms({ ...forms, azure: { ...forms.azure, voice: e.target.value } })}
            >
              <option value="en-ZA-LeahNeural">Leah · South African English (female)</option>
              <option value="af-ZA-AdriNeural">Adri · Afrikaans (female)</option>
            </select>
          </Field>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <button type="button" className="btn" onClick={() => saveIntegration('azure')} disabled={!forms.azure.region || !(forms.azure.apiKey || integrations.azure?.configured)}>
            Save Azure voice
          </button>
          <button type="button" className="btn" onClick={testAzure} disabled={!azureReady || muted}>
            <PlayIcon size={14} /> Test Azure voice
          </button>
        </div>
      </div>

      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>Piper-compatible speech generation</h3>
          <div className="spacer" />
          <span className={`pill ${integrations.piper?.configured ? 'ok' : 'plain'}`}>{integrations.piper?.configured ? 'Configured' : 'Optional'}</span>
        </div>
        <p className="small muted" style={{ marginBottom: 10 }}>
          Add a Piper HTTP server that accepts <code>{'{ "text": "...", "voice": "..." }'}</code> and returns audio. EVA uses it instead of the browser voice when configured.
        </p>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1, minWidth: 240 }}>
            <label>Piper server URL</label>
            <input className="input" value={forms.piper.baseUrl} onChange={(e) => setForms({ ...forms, piper: { ...forms.piper, baseUrl: e.target.value } })} placeholder="http://host:5000/tts" />
          </div>
          <button type="button" className="btn" onClick={() => saveIntegration('piper')}>Save server</button>
          <button type="button" className="btn" onClick={testPiper} disabled={!integrations.piper?.configured}>
            <PlayIcon size={14} /> Test
          </button>
        </div>
        <div className="notice" style={{ marginTop: 12 }}>
          <StopIcon size={16} />
          <span>
            Engine status: browser speech {voice.supported.tts ? 'available' : 'unavailable'} · Whisper {integrations.whisper?.configured ? 'configured' : 'not configured'} · Piper{' '}
            {integrations.piper?.configured ? 'configured' : 'not configured'}. {engines?.note || ''}
          </span>
        </div>
      </div>
    </div>
  );
}
