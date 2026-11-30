import React, { useRef, useState } from 'react';
import { api } from '../../api';
import { useApp } from '../../state/AppContext';
import Avatar from '../Avatar';
import { Field, Toggle } from '../UI';
import { UploadIcon, XIcon } from '../Icons';

const PRESETS = [
  { label: 'Midnight', skin: '#e8b79b', hair: '#2a1c22', eyes: '#3f7d8c', outfit: '#1c1b2b', accent: '#a855f7' },
  { label: 'Amber', skin: '#d9a07c', hair: '#3b2118', eyes: '#7a5a2e', outfit: '#2a1d17', accent: '#f59e0b' },
  { label: 'Ice', skin: '#f0c8b4', hair: '#c9c2d8', eyes: '#4a90b8', outfit: '#141a2a', accent: '#38bdf8' },
  { label: 'Rose', skin: '#b97a5f', hair: '#1c1418', eyes: '#4c6b3f', outfit: '#241523', accent: '#f472b6' },
];

const COLORS = [
  { key: 'skin', label: 'Skin tone' },
  { key: 'hair', label: 'Hair' },
  { key: 'eyes', label: 'Eyes' },
  { key: 'outfit', label: 'Outfit' },
  { key: 'accent', label: 'Accent glow' },
];

export default function AvatarPanel() {
  const { prefs, updatePrefs, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const avatar = prefs?.avatar || {};

  const setAvatar = async (patch) => {
    try {
      await updatePrefs({ avatar: patch });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const data = await api.upload('/files', file);
      await setAvatar({ customImageFileId: data.file.id });
      toast('Custom portrait set. The live vector avatar is paused while a photo is used.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-2">
      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>Preview</h3>
          <div className="spacer" />
          <span className="pill plain">Live vector avatar</span>
        </div>
        <div style={{ display: 'grid', placeItems: 'center', padding: '8px 0 18px' }}>
          <Avatar state="idle" size={260} appearance={avatar} />
        </div>
        <p className="tiny muted center">
          Blinking, breathing, gaze and lip movement are real animation driven by EVA’s state — not a static image.
        </p>
        <div className="row" style={{ marginTop: 14, justifyContent: 'center' }}>
          <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()} disabled={busy}>
            <UploadIcon size={13} /> {busy ? 'Uploading…' : 'Use my own portrait'}
          </button>
          {avatar.customImageFileId ? (
            <button type="button" className="btn btn-sm" onClick={() => setAvatar({ customImageFileId: null })}>
              <XIcon size={13} /> Back to vector avatar
            </button>
          ) : null}
          <input ref={fileRef} type="file" hidden accept="image/*" onChange={upload} />
        </div>
      </div>

      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>Appearance</h3>
        </div>
        <div className="stack">
          <div className="row">
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className="btn btn-sm"
                onClick={() => setAvatar({ ...preset, label: undefined })}
                title={preset.label}
              >
                <span style={{ width: 12, height: 12, borderRadius: '50%', background: `linear-gradient(120deg, ${preset.skin}, ${preset.hair} 55%, ${preset.accent})`, display: 'inline-block' }} />
                {preset.label}
              </button>
            ))}
          </div>
          <div className="divider" />
          {COLORS.map((color) => (
            <Field key={color.key} label={color.label}>
              <div className="row">
                <input
                  type="color"
                  value={avatar[color.key] || '#888888'}
                  onChange={(e) => setAvatar({ [color.key]: e.target.value })}
                  style={{ width: 46, height: 34, borderRadius: 8, border: '1px solid var(--line-strong)', background: 'transparent' }}
                />
                <input className="input mono" style={{ maxWidth: 110 }} value={avatar[color.key] || ''} onChange={(e) => setAvatar({ [color.key]: e.target.value })} />
              </div>
            </Field>
          ))}
          <div className="divider" />
          <Toggle
            checked={!!avatar.fullScreen}
            onChange={(v) => setAvatar({ fullScreen: v })}
            label="Offer full-screen companion mode"
            hint="Shows a button on Home to open EVA as a full-screen presence."
          />
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setAvatar({ skin: '#e8b79b', hair: '#2a1c22', eyes: '#3f7d8c', outfit: '#1c1b2b', accent: '#a855f7' })}
          >
            Reset appearance
          </button>
        </div>
      </div>
    </div>
  );
}
