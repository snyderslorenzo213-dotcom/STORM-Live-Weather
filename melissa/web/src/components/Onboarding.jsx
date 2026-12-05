import { useState } from 'react';
import Avatar from './Avatar.jsx';
import { Icon } from './Icons.jsx';

const LANGUAGES = [
  { id: 'auto', label: 'Both', hint: 'I follow you' },
  { id: 'en', label: 'English', hint: 'English' },
  { id: 'af', label: 'Afrikaans', hint: 'Afrikaans' },
  { id: 'kaaps', label: 'Kaaps', hint: 'Kaapse stijl' },
];

const ACCENTS = [
  { id: 'amber', label: 'Amber' },
  { id: 'rose', label: 'Rose' },
  { id: 'teal', label: 'Teal' },
  { id: 'violet', label: 'Violet' },
];

export default function Onboarding({ settings, saving, onDone }) {
  const [name, setName] = useState(settings.ownerName || '');
  const [language, setLanguage] = useState(settings.language || 'auto');
  const [accent, setAccent] = useState(settings.accent || 'amber');

  const submit = (event) => {
    event.preventDefault();
    onDone({
      ownerName: name.trim(),
      language,
      accent,
      onboarded: true,
    });
  };

  return (
    <div className="onboarding">
      <div className="onboarding__glow" aria-hidden="true" />

      <div className="onboarding__hero">
        <Avatar size={132} state="idle" />
        <p className="onboarding__eyebrow">Cape Town · always in your corner</p>
        <h1>
          Hi, I&apos;m <span>Melissa</span>.
        </h1>
        <p className="onboarding__lede">
          Your personal AI companion. I listen, I remember, and I help you keep the day
          moving — in English, Afrikaans, or a bit of Kaaps.
        </p>
      </div>

      <form className="onboarding__form" onSubmit={submit}>
        <label className="field">
          <span className="field__label">What should I call you?</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Your name"
            autoComplete="given-name"
            autoFocus
          />
        </label>

        <div className="field">
          <span className="field__label">How should we talk?</span>
          <div className="option-grid">
            {LANGUAGES.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`option${language === option.id ? ' is-active' : ''}`}
                onClick={() => setLanguage(option.id)}
              >
                <strong>{option.label}</strong>
                <span>{option.hint}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="field__label">Pick my glow</span>
          <div className="swatches">
            {ACCENTS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`swatch swatch--${option.id}${accent === option.id ? ' is-active' : ''}`}
                onClick={() => setAccent(option.id)}
                aria-label={option.label}
                aria-pressed={accent === option.id}
              />
            ))}
          </div>
        </div>

        <button type="submit" className="btn btn--primary btn--block" disabled={saving}>
          {saving ? 'One moment…' : 'Meet Melissa'}
          {!saving && <Icon name="chevronRight" size={18} />}
        </button>

        <p className="onboarding__fine">
          Everything stays on your own private server. No API keys, no accounts, no bills.
        </p>
      </form>
    </div>
  );
}
