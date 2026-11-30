import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../state/AppContext';
import { Field, Modal, StatusPill, Toggle } from '../components/UI';
import ProvidersPanel from '../components/settings/ProvidersPanel';
import AvatarPanel from '../components/settings/AvatarPanel';
import OfflinePanel from '../components/settings/OfflinePanel';
import { AlertIcon, CheckIcon, DownloadIcon, LogoutIcon, ShieldIcon, TrashIcon, XIcon } from '../components/Icons';

const TABS = [
  { key: 'identity', label: 'Identity' },
  { key: 'personality', label: 'Personality' },
  { key: 'providers', label: 'Providers' },
  { key: 'avatar', label: 'Avatar' },
  { key: 'offline', label: 'Offline AI' },
  { key: 'privacy', label: 'Privacy' },
  { key: 'account', label: 'Account' },
  { key: 'capabilities', label: 'Capabilities' },
  { key: 'android', label: 'Android' },
];

const MODES = [
  { key: 'standard', label: 'Standard', desc: 'Balanced, clear and neutral. Good default for everyday tasks.' },
  { key: 'professional', label: 'Professional', desc: 'Structured, concise and businesslike. Minimal small talk.' },
  { key: 'companion', label: 'Friendly companion', desc: 'Warm, personal and emotionally attentive without being sycophantic.' },
  { key: 'creative', label: 'Creative', desc: 'Imaginative, expressive and playful. Great for ideas and writing.' },
  { key: 'adult', label: 'Adult · private', desc: 'Direct and private for consenting adults, with strict safeguards.' },
];

export default function Settings() {
  const { user, prefs, updatePrefs, toast, logout, refreshStatus } = useApp();
  const [tab, setTab] = useState('identity');
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [evaName, setEvaName] = useState(prefs?.evaName || 'EVA');
  const [adultPin, setAdultPin] = useState('');
  const [adultPinConfirm, setAdultPinConfirm] = useState('');
  const [password, setPassword] = useState({ current: '', next: '', confirm: '' });
  const [sessions, setSessions] = useState([]);
  const [features, setFeatures] = useState([]);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDisplayName(user?.displayName || '');
  }, [user?.displayName]);

  useEffect(() => {
    setEvaName(prefs?.evaName || 'EVA');
  }, [prefs?.evaName]);

  useEffect(() => {
    api.get('/auth/sessions').then((d) => setSessions(d.sessions)).catch(() => {});
    api.get('/system/capabilities').then((d) => setFeatures(d.features)).catch(() => {});
  }, [tab]);

  const setPref = async (patch, success) => {
    try {
      await updatePrefs(patch);
      if (success) toast(success, 'ok');
      refreshStatus();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const saveIdentity = async () => {
    setBusy(true);
    try {
      await api.patch('/auth/me', { displayName });
      await setPref({ evaName }, 'Profile saved.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const enableAdult = async () => {
    if (!/^\d{4,8}$/.test(adultPin)) {
      toast('Choose a 4–8 digit PIN.', 'error');
      return;
    }
    if (adultPin !== adultPinConfirm) {
      toast('The PINs do not match.', 'error');
      return;
    }
    await setPref({ adultEnabled: true, adultPin }, 'Adult mode enabled. Your PIN is required to turn it on again.');
    setAdultPin('');
    setAdultPinConfirm('');
  };

  const changePassword = async () => {
    if (password.next.length < 8) {
      toast('Use at least 8 characters.', 'error');
      return;
    }
    if (password.next !== password.confirm) {
      toast('The new passwords do not match.', 'error');
      return;
    }
    try {
      await api.post('/auth/password', { currentPassword: password.current, newPassword: password.next });
      setPassword({ current: '', next: '', confirm: '' });
      toast('Password changed. Other sessions were signed out.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const revoke = async (id) => {
    try {
      await api.del(`/auth/sessions/${id}`);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      toast('Session revoked.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const deleteAccount = async () => {
    try {
      await api.del('/account', { password: deletePassword });
      toast('Your account and data were deleted.', 'ok');
      await logout();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="page stack">
      <div>
        <h2 className="h2">Settings</h2>
        <p className="muted small">You own the data, the providers and the permissions. Everything here is reversible except deletion.</p>
      </div>

      <div className="tabs">
        {TABS.map((t) => (
          <button key={t.key} type="button" className={`tab ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'identity' ? (
        <div className="grid grid-2">
          <div className="panel panel-pad">
            <div className="panel-head"><h3>Your profile</h3></div>
            <div className="stack">
              <Field label="Your name">
                <input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={80} />
              </Field>
              <Field label="EVA’s name" hint="What you call her. Applies everywhere in the interface.">
                <input className="input" value={evaName} onChange={(e) => setEvaName(e.target.value)} maxLength={24} />
              </Field>
              <Field label="Language">
                <select className="select" value={prefs?.language || 'en'} onChange={(e) => setPref({ language: e.target.value }, 'Language updated.')}>
                  <option value="en">English</option>
                  <option value="af">Afrikaans</option>
                </select>
              </Field>
              <button type="button" className="btn btn-primary" onClick={saveIdentity} disabled={busy}>Save profile</button>
            </div>
          </div>

          <div className="panel panel-pad">
            <div className="panel-head"><h3>Interface</h3></div>
            <div className="stack">
              <Field label="Theme">
                <select className="select" value={prefs?.theme || 'midnight'} onChange={(e) => setPref({ theme: e.target.value })}>
                  <option value="midnight">Midnight (violet)</option>
                  <option value="violet">Deep violet</option>
                  <option value="graphite">Graphite (silver)</option>
                </select>
              </Field>
              <Toggle
                checked={!!prefs?.proactive}
                onChange={(v) => setPref({ proactive: v })}
                label="Allow proactive suggestions"
                hint="EVA may offer one relevant follow-up or reminder when it genuinely helps."
              />
              <div className="notice">
                <ShieldIcon size={16} /> Theme and language apply immediately. EVA replies in Afrikaans when you set it, unless you write in another language.
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'personality' ? (
        <div className="stack">
          <div className="grid grid-2">
            {MODES.map((mode) => {
              const locked = mode.key === 'adult' && !prefs?.adultEnabled;
              const active = prefs?.personalityMode === mode.key;
              return (
                <button
                  key={mode.key}
                  type="button"
                  className="card"
                  onClick={() => {
                    if (locked) {
                      toast('Enable adult mode below first.', 'error');
                      return;
                    }
                    setPref({ personalityMode: mode.key }, `${mode.label} mode selected.`);
                  }}
                  style={{
                    textAlign: 'left',
                    cursor: locked ? 'not-allowed' : 'pointer',
                    borderColor: active ? 'rgba(139,92,246,.55)' : undefined,
                    background: active ? 'linear-gradient(160deg, rgba(139,92,246,.16), rgba(13,13,22,.6))' : undefined,
                    opacity: locked ? 0.55 : 1,
                  }}
                >
                  <div className="row">
                    <div className="icon-tile">{active ? <CheckIcon /> : <ShieldIcon />}</div>
                    <div style={{ flex: 1 }}>
                      <h4>{mode.label}</h4>
                      {locked ? <span className="tiny muted">Locked — enable adult mode below</span> : null}
                    </div>
                    {active ? <span className="pill ok" style={{ fontSize: 10 }}>Active</span> : null}
                  </div>
                  <p>{mode.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="panel panel-pad">
            <div className="panel-head">
              <h3>Adult mode</h3>
              <div className="spacer" />
              <span className={`pill ${prefs?.adultEnabled ? 'ok' : 'plain'}`}>{prefs?.adultEnabled ? 'Enabled' : 'Off'}</span>
            </div>
            {prefs?.adultEnabled ? (
              <div className="stack-sm">
                <div className="notice ok">
                  <ShieldIcon size={16} /> Adult mode is enabled and PIN-protected. Adult conversations are excluded from memory unless you explicitly allow it below.
                </div>
                <Toggle
                  checked={!!prefs?.privacy?.saveAdultConversations}
                  onChange={(v) => setPref({ privacy: { saveAdultConversations: v } }, v ? 'Adult conversations may be summarised into memory.' : 'Adult conversations excluded from memory.')}
                  label="Allow summarising adult conversations into memory"
                  hint="Off by default. Adult chats are still stored in your private history."
                />
                <button type="button" className="btn btn-danger btn-sm" onClick={() => setPref({ adultEnabled: false }, 'Adult mode disabled.')}>
                  Disable adult mode
                </button>
              </div>
            ) : (
              <div className="stack">
                <p className="small muted">
                  Adult mode is for consenting adults only. It adds privacy protections and strict safeguards: no minors, no non-consensual content, no exposure of your personal memories. Set a PIN you will remember — it is required to re-enable the mode.
                </p>
                <div className="grid grid-2">
                  <Field label="PIN (4–8 digits)">
                    <input className="input" type="password" inputMode="numeric" value={adultPin} onChange={(e) => setAdultPin(e.target.value.replace(/\D/g, '').slice(0, 8))} autoComplete="new-password" />
                  </Field>
                  <Field label="Confirm PIN">
                    <input className="input" type="password" inputMode="numeric" value={adultPinConfirm} onChange={(e) => setAdultPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 8))} autoComplete="new-password" />
                  </Field>
                </div>
                <button type="button" className="btn btn-primary" onClick={enableAdult} disabled={!adultPin || adultPin !== adultPinConfirm}>
                  Enable adult mode
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {tab === 'providers' ? <ProvidersPanel /> : null}
      {tab === 'avatar' ? <AvatarPanel /> : null}
      {tab === 'offline' ? <OfflinePanel /> : null}

      {tab === 'privacy' ? (
        <div className="grid grid-2">
          <div className="panel panel-pad">
            <div className="panel-head"><h3>Memory & tools</h3></div>
            <div className="stack">
              <Toggle checked={!!prefs?.memoryEnabled} onChange={(v) => setPref({ memoryEnabled: v })} label="Long-term memory" hint="EVA keeps approved personal information between conversations." />
              <Toggle checked={!!prefs?.memoryPaused} onChange={(v) => setPref({ memoryPaused: v })} label="Pause memory collection" hint="Stop saving new memories without deleting existing ones." disabled={!prefs?.memoryEnabled} />
              <Toggle checked={!!prefs?.privacy?.allowToolNetwork} onChange={(v) => setPref({ privacy: { allowToolNetwork: v } })} label="Allow tools to access the internet" hint="Needed for web fetch and research tools." />
              <Toggle checked={!!prefs?.privacy?.requireApprovalSensitive} onChange={(v) => setPref({ privacy: { requireApprovalSensitive: v } })} label="Require approval for external actions" hint="Plugin and MCP calls, and phone actions, need your explicit approval." />
            </div>
          </div>

          <div className="panel panel-pad">
            <div className="panel-head"><h3>Your data</h3></div>
            <div className="stack">
              <a className="btn" href="/api/account/export">
                <DownloadIcon size={15} /> Export everything as JSON
              </a>
              <p className="tiny muted">Includes conversations, messages, memories, files metadata, plugins, actions and preferences. API keys and passwords are never included.</p>
              <div className="divider" />
              <button type="button" className="btn btn-danger" onClick={() => setDeleteOpen(true)}>
                <TrashIcon size={15} /> Delete my account and data
              </button>
              <p className="tiny muted">Deletes the account, every conversation, memory, file and integration. This cannot be undone.</p>
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'account' ? (
        <div className="grid grid-2">
          <div className="panel panel-pad">
            <div className="panel-head"><h3>Account</h3></div>
            <dl className="kv">
              <dt>Email</dt>
              <dd>{user?.email}</dd>
              <dt>Display name</dt>
              <dd>{user?.displayName}</dd>
              <dt>Member since</dt>
              <dd>{user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—'}</dd>
            </dl>
            <div className="divider" style={{ margin: '14px 0' }} />
            <button type="button" className="btn" onClick={logout}><LogoutIcon size={15} /> Sign out</button>
          </div>

          <div className="panel panel-pad">
            <div className="panel-head"><h3>Change password</h3></div>
            <div className="stack">
              <Field label="Current password">
                <input className="input" type="password" value={password.current} onChange={(e) => setPassword({ ...password, current: e.target.value })} autoComplete="current-password" />
              </Field>
              <Field label="New password">
                <input className="input" type="password" value={password.next} onChange={(e) => setPassword({ ...password, next: e.target.value })} autoComplete="new-password" />
              </Field>
              <Field label="Confirm new password">
                <input className="input" type="password" value={password.confirm} onChange={(e) => setPassword({ ...password, confirm: e.target.value })} autoComplete="new-password" />
              </Field>
              <button type="button" className="btn btn-primary" onClick={changePassword} disabled={!password.current || !password.next}>Update password</button>
            </div>
          </div>

          <div className="panel panel-pad" style={{ gridColumn: '1 / -1' }}>
            <div className="panel-head"><h3>Active sessions</h3></div>
            <div className="stack-sm">
              {sessions.map((s) => (
                <div key={s.id} className="list-item">
                  <div className="icon-tile"><ShieldIcon /></div>
                  <div className="grow">
                    <div className="title">{s.user_agent || 'Unknown device'}</div>
                    <div className="sub">Last seen {new Date(s.last_seen).toLocaleString()}</div>
                  </div>
                  <button type="button" className="btn btn-sm" onClick={() => revoke(s.id)}>Revoke</button>
                </div>
              ))}
              {!sessions.length ? <span className="muted small">No sessions found.</span> : null}
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'capabilities' ? (
        <div className="panel panel-pad">
          <div className="panel-head">
            <h3>What works right now</h3>
          </div>
          <p className="small muted" style={{ marginBottom: 14 }}>
            An honest status for every capability. Nothing is marked ready unless it is actually functional in this build.
          </p>
          <div className="stack-sm">
            {features.map((f) => (
              <div key={f.id} className="list-item">
                <div className="grow">
                  <div className="title">{f.label}</div>
                  <div className="sub" style={{ whiteSpace: 'normal' }}>{f.detail}</div>
                </div>
                <StatusPill status={f} />
              </div>
            ))}
            {!features.length ? <span className="muted small">Loading…</span> : null}
          </div>
        </div>
      ) : null}

      {tab === 'android' ? (
        <div className="stack">
          <div className="panel panel-pad">
            <div className="panel-head">
              <h3>Android app</h3>
              <div className="spacer" />
              <span className={`pill ${typeof window !== 'undefined' && window.EvaNative ? 'ok' : 'plain'}`}>
                {typeof window !== 'undefined' && window.EvaNative ? 'Running inside Android shell' : 'Web build'}
              </span>
            </div>
            <p className="small soft">
              EVA ships as a Kotlin Android shell in <code>android/</code>. It hosts this interface in a WebView and exposes a native bridge for voice, intents, permissions and local inference. This workspace cannot compile Android, so no APK is produced here — the GitHub Actions workflow builds a debug APK.
            </p>
            <dl className="kv" style={{ marginTop: 14 }}>
              <dt>Project</dt>
              <dd><code>android/</code> · Gradle 8.9 · Kotlin 2.0 · compileSdk 35 · arm64-v8a</dd>
              <dt>Build</dt>
              <dd><code>.github/workflows/android.yml</code> → <code>assembleDebug</code> → APK artifact</dd>
              <dt>Bridge</dt>
              <dd><code>window.EvaNative.execute(kind, payloadJson)</code>, <code>getCapabilities()</code>, <code>startListening()</code></dd>
              <dt>Local inference</dt>
              <dd>llama.cpp JNI interface prepared; GGUF models are managed through the runtime integration</dd>
            </dl>
            <div className="notice info" style={{ marginTop: 14 }}>
              <AlertIcon size={16} /> A web app is not an APK. The Android project is a separate, documented export with a reproducible CI build — install it from the workflow artifact.
            </div>
          </div>

          <div className="panel panel-pad">
            <div className="panel-head"><h3>Android permissions requested</h3></div>
            <div className="row">
              {['RECORD_AUDIO', 'INTERNET', 'POST_NOTIFICATIONS', 'READ_CONTACTS', 'CALL_PHONE', 'SEND_SMS', 'WRITE_CALENDAR', 'READ_MEDIA_IMAGES'].map((p) => (
                <span key={p} className="pill plain mono" style={{ fontSize: 10 }}>{p}</span>
              ))}
            </div>
            <p className="tiny muted" style={{ marginTop: 10 }}>
              Each permission is requested at the moment it is needed, never on launch. Microphone use always shows Android’s indicator.
            </p>
          </div>
        </div>
      ) : null}

      {deleteOpen ? (
        <Modal
          title="Delete account?"
          onClose={() => setDeleteOpen(false)}
          footer={
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setDeleteOpen(false)}>Cancel</button>
              <button type="button" className="btn btn-danger" onClick={deleteAccount} disabled={!deletePassword}>Delete everything</button>
            </div>
          }
        >
          <div className="notice bad">
            <AlertIcon size={18} /> This permanently deletes your account, conversations, memories, uploaded files, plugins and approvals.
          </div>
          <Field label="Confirm with your password">
            <input className="input" type="password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} autoComplete="current-password" />
          </Field>
        </Modal>
      ) : null}
    </div>
  );
}
