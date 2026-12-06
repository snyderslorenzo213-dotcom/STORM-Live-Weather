import { useEffect, useRef, useState } from 'react';
import { Card, Chip, Slider, Toggle } from './ui.jsx';
import { Icon } from './Icons.jsx';
import { speechSynthesisSupported } from '../lib/voice.js';

const LANGUAGES = [
  { id: 'auto', label: 'Both' },
  { id: 'en', label: 'English' },
  { id: 'af', label: 'Afrikaans' },
  { id: 'kaaps', label: 'Kaaps' },
];

const ACCENTS = ['amber', 'rose', 'teal', 'violet'];

function AutoField({ label, value, onCommit, hint, ...props }) {
  const [local, setLocal] = useState(value ?? '');
  const committed = useRef(value ?? '');

  useEffect(() => {
    setLocal(value ?? '');
    committed.current = value ?? '';
  }, [value]);

  const commit = () => {
    if (local !== committed.current) {
      committed.current = local;
      onCommit(local);
    }
  };

  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <input
        value={local}
        onChange={(event) => setLocal(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
        {...props}
      />
      {hint ? <span className="field__hint">{hint}</span> : null}
    </label>
  );
}

function AutoTextArea({ label, value, onCommit, hint, ...props }) {
  const [local, setLocal] = useState(value ?? '');

  useEffect(() => {
    setLocal(value ?? '');
  }, [value]);

  // Save as you type — the app debounces the request. A long instruction can be
  // typed and then left by tapping another tab, which never fires a blur.
  const handleChange = (event) => {
    const next = event.target.value;
    setLocal(next);
    onCommit(next);
  };

  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <textarea value={local} onChange={handleChange} {...props} />
      {hint ? <span className="field__hint">{hint}</span> : null}
    </label>
  );
}

export default function SettingsView({
  settings,
  ai,
  voices,
  notifications,
  saving,
  onUpdate,
  onTestVoice,
  onExport,
  onImportFile,
  onWipe,
  onEnableNotifications,
}) {
  const fileRef = useRef(null);

  const language = settings.language || 'auto';

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <p className="page-head__eyebrow">Make her yours</p>
          <h1>Settings</h1>
        </div>
        {saving ? <span className="saving-pill">Saving…</span> : null}
      </header>

      <Card title="You">
        <AutoField
          label="Your name"
          value={settings.ownerName}
          onCommit={(value) => onUpdate({ ownerName: value.trim() })}
          placeholder="What Melissa calls you"
        />
        <AutoField
          label="Your city"
          value={settings.city}
          onCommit={(value) => onUpdate({ city: value.trim() })}
          placeholder="Cape Town"
        />
        <div className="field">
          <span className="field__label">How should she speak to you?</span>
          <div className="chip-row">
            {LANGUAGES.map((option) => (
              <Chip
                key={option.id}
                active={language === option.id}
                onClick={() => onUpdate({ language: option.id })}
              >
                {option.label}
              </Chip>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="field__label">Her glow</span>
          <div className="swatches">
            {ACCENTS.map((accent) => (
              <button
                key={accent}
                type="button"
                className={`swatch swatch--${accent}${settings.accent === accent ? ' is-active' : ''}`}
                onClick={() => onUpdate({ accent })}
                aria-label={accent}
                aria-pressed={settings.accent === accent}
              />
            ))}
          </div>
        </div>
      </Card>

      <Card title="Business settings" className="card--business">
        <p className="card__lede">
          If you run your own thing, Melissa will use this when work comes up.
        </p>
        <AutoField
          label="Business name"
          value={settings.businessName}
          onCommit={(value) => onUpdate({ businessName: value.trim() })}
          placeholder="e.g. Thandi Studio"
        />
        <AutoField
          label="What it does"
          value={settings.businessTagline}
          onCommit={(value) => onUpdate({ businessTagline: value.trim() })}
          placeholder="One line about your business"
        />
        <AutoField
          label="Business hours"
          value={settings.businessHours}
          onCommit={(value) => onUpdate({ businessHours: value.trim() })}
          placeholder="09:00 - 17:00"
        />
      </Card>

      <Card title="Personality">
        <Slider
          label="Warmth"
          value={settings.warmth}
          onChange={(value) => onUpdate({ warmth: value })}
          hint="How openly caring she is."
        />
        <Slider
          label="Playfulness"
          value={settings.playfulness}
          onChange={(value) => onUpdate({ playfulness: value })}
          hint="How much humour slips in."
        />
        <Slider
          label="Directness"
          value={settings.directness}
          onChange={(value) => onUpdate({ directness: value })}
          hint="How quickly she gets to the point."
        />
        <Slider
          label="Formality"
          value={settings.formality}
          onChange={(value) => onUpdate({ formality: value })}
          hint="Casual Cape Town phrasing on the left, more polished on the right."
        />
        <Slider
          label="Brevity"
          value={settings.brevity}
          onChange={(value) => onUpdate({ brevity: value })}
          hint="Higher keeps her answers shorter."
        />
      </Card>

      <Card title="Her base instructions">
        <p className="card__lede">
          Add your own rules to the core of how Melissa thinks and speaks. They travel with every
          reply.
        </p>
        <AutoTextArea
          label="Custom instructions"
          value={settings.personaNotes}
          onCommit={(value) => onUpdate({ personaNotes: value })}
          placeholder="e.g. Call me boss. Keep money talk short. Never suggest gym before 6am."
          hint="Optional. Leave blank to use her normal personality."
          maxLength={600}
          rows={4}
        />
      </Card>

      <Card title="Voice">
        <Toggle
          checked={settings.voiceEnabled}
          onChange={(value) => onUpdate({ voiceEnabled: value })}
          label="Spoken replies"
          hint="Melissa reads her answers out loud."
        />
        <Toggle
          checked={settings.autoSpeak}
          onChange={(value) => onUpdate({ autoSpeak: value })}
          label="Speak automatically"
          hint="Every reply is spoken as soon as it arrives."
        />
        <label className="field">
          <span className="field__label">Voice</span>
          <select
            value={settings.voiceName || ''}
            onChange={(event) => onUpdate({ voiceName: event.target.value })}
          >
            <option value="">Automatic (best for my language)</option>
            {voices.map((voice) => (
              <option key={`${voice.name}-${voice.lang}`} value={voice.name}>
                {voice.name} · {voice.lang}
              </option>
            ))}
          </select>
          {!speechSynthesisSupported ? (
            <span className="field__hint">
              This browser can’t speak out loud. Try Chrome, or use your phone’s screen reader —
              typing and voice input still work.
            </span>
          ) : !voices.length ? (
            <span className="field__hint">
              No voices found on this phone yet. If spoken replies stay silent, add a voice in
              Android Settings → Accessibility → Text-to-speech.
            </span>
          ) : null}
        </label>
        <Slider
          label="Speed"
          value={Math.round(settings.rate * 100)}
          min={70}
          max={130}
          onChange={(value) => onUpdate({ rate: value / 100 })}
        />
        <Slider
          label="Pitch"
          value={Math.round(settings.pitch * 100)}
          min={70}
          max={130}
          onChange={(value) => onUpdate({ pitch: value / 100 })}
        />
        <button type="button" className="btn btn--ghost btn--block" onClick={onTestVoice}>
          <Icon name="volume" size={16} /> Hear my voice
        </button>
      </Card>

      <Card title="Proactive & hands-free">
        <Toggle
          checked={settings.proactive}
          onChange={(value) => onUpdate({ proactive: value })}
          label="Suggest useful things"
          hint="Ideas on your Today page, based on what you’ve told her."
        />
        <Toggle
          checked={settings.handsFree}
          onChange={(value) => onUpdate({ handsFree: value })}
          label="Hands-free listening"
          hint="While MELISSA is open, say “Melissa…” and she answers. Needs Chrome and mic permission."
        />
        <Toggle
          checked={notifications === 'granted'}
          onChange={(value) => {
            if (value) onEnableNotifications();
          }}
          label="Reminder notifications"
          hint={
            notifications === 'granted'
              ? 'On — reminders pop up while MELISSA is open.'
              : notifications === 'denied'
                ? 'Blocked in your browser settings. Allow notifications for this site.'
                : 'Tap to allow reminders to pop up.'
          }
          disabled={notifications === 'denied'}
        />
      </Card>

      <Card title="Memory & privacy">
        <Toggle
          checked={settings.memoryEnabled}
          onChange={(value) => onUpdate({ memoryEnabled: value })}
          label="Use my memory book"
          hint="Off means she won’t save or use memories in conversation."
        />
        <div className="row-actions">
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => {
              if (window.confirm('Forget every saved memory? This cannot be undone.')) {
                onWipe('memories');
              }
            }}
          >
            <Icon name="trash" size={15} /> Forget all memories
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => {
              if (window.confirm('Delete every conversation? This cannot be undone.')) {
                onWipe('conversations');
              }
            }}
          >
            <Icon name="chat" size={15} /> Delete conversations
          </button>
        </div>
        <p className="fine">
          Your conversations, memories and reminders live on your own private server — never on
          someone else&apos;s cloud.
        </p>
      </Card>

      <Card title="Backup & restore">
        <div className="row-actions">
          <button type="button" className="btn btn--ghost" onClick={onExport}>
            <Icon name="download" size={15} /> Download backup
          </button>
          <button type="button" className="btn btn--ghost" onClick={() => fileRef.current?.click()}>
            <Icon name="upload" size={15} /> Restore backup
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onImportFile(file);
          }}
        />
        <p className="fine">
          The backup is a single JSON file with every conversation, memory, task, note and
          reminder.
        </p>
        <button
          type="button"
          className="btn btn--danger btn--block"
          onClick={() => {
            if (window.confirm('Erase everything and start fresh? This cannot be undone.')) {
              onWipe('all');
            }
          }}
        >
          Reset everything
        </button>
      </Card>

      <Card title="About">
        <div className="about">
          <span className={`status-dot${ai?.ready ? ' is-ready' : ''}`} />
          <div>
            <strong>
              {ai?.ready ? 'AI engine ready' : ai?.error ? ai.error : 'AI engine starting'}
            </strong>
            <em>
              {ai?.provider === 'groq'
                ? `Running ${ai.model} on Groq · hosted, fast`
                : `Running ${ai?.model || 'a local model'} on your own server · no API keys, no accounts`}
            </em>
          </div>
        </div>
        <p className="fine">
          MELISSA v1.0 · Cape Town. Voice input and spoken replies use the speech engine built
          into your browser. Install her to your home screen for a full-screen app.
        </p>
      </Card>
    </section>
  );
}
