import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Avatar from '../components/Avatar';
import CompanionMode from '../components/CompanionMode';
import { useApp } from '../state/AppContext';
import { api } from '../api';
import {
  BrainIcon,
  ChatIcon,
  ChevronRight,
  ConversationsIcon,
  CpuIcon,
  GlobeIcon,
  ImageIcon,
  MicIcon,
  PhoneIcon,
  PuzzleIcon,
  ShieldIcon,
  SparkIcon,
  WaveIcon,
} from '../components/Icons';

function greeting() {
  const hour = new Date().getHours();
  if (hour < 5) return 'Still awake';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function Home() {
  const { prefs, status, user, t, refreshStatus } = useApp();
  const [features, setFeatures] = useState([]);
  const [companion, setCompanion] = useState(false);

  useEffect(() => {
    api.get('/system/capabilities').then((d) => setFeatures(d.features)).catch(() => {});
    refreshStatus();
  }, [refreshStatus]);

  const ready = features.filter((f) => f.status === 'ready');
  const attention = features.filter((f) => ['needs_provider', 'needs_key', 'needs_runtime', 'offline'].includes(f.status));
  const modeLabel = {
    standard: 'Standard',
    professional: 'Professional',
    companion: 'Companion',
    creative: 'Creative',
    adult: 'Adult · private',
  }[prefs?.personalityMode] || 'Companion';

  return (
    <div className="page stack">
      <section className="panel hero">
        <div className="hero-copy">
          <div className="eyebrow">{greeting()}, {user?.displayName || 'friend'}</div>
          <h1 className="hero-title">
            I’m <em>{prefs?.evaName || 'EVA'}</em>.
            <br />
            What shall we work on?
          </h1>
          <p className="soft" style={{ maxWidth: 460 }}>
            {status?.ready
              ? `Connected through ${status.chatRoute.provider} on ${status.chatRoute.model}. I remember what you allow me to, and I will always tell you when I cannot do something.`
              : 'I do not have an AI provider yet. Add one in Settings and we can start talking — I will not pretend to think without one.'}
          </p>

          <div className="row">
            <span className={`pill ${status?.ready ? 'ok' : 'warn'}`}>
              <span className="dot" />
              {status?.ready ? (status.chatRoute?.kind === 'ollama' ? 'Local model' : 'Cloud connected') : 'No provider'}
            </span>
            <span className="pill plain">
              <CpuIcon size={13} /> {status?.chatRoute?.model || 'No model'}
            </span>
            <span className="pill plain">
              <SparkIcon size={13} /> {modeLabel}
            </span>
            {prefs?.language === 'af' ? <span className="pill plain">Afrikaans</span> : null}
          </div>

          <div className="row" style={{ marginTop: 4 }}>
            <Link to="/eva?listen=1" className="btn btn-primary btn-lg">
              <MicIcon size={17} /> {t('home.talk')}
            </Link>
            <Link to="/eva" className="btn btn-lg">
              <ChatIcon size={17} /> {t('home.openChat')}
            </Link>
            {prefs?.avatar?.fullScreen !== false ? (
              <button type="button" className="btn btn-lg" onClick={() => setCompanion(true)}>
                <SparkIcon size={17} /> Full screen
              </button>
            ) : null}
          </div>
        </div>

        <div className="hero-avatar">
          <Avatar state="idle" size={380} appearance={prefs?.avatar} speakingLevel={0} />
        </div>
      </section>

      {!status?.ready ? (
        <div className="notice warn">
          <ShieldIcon size={18} />
          <div>
            <strong>EVA has no brain configured yet.</strong> Add an OpenAI-compatible, Anthropic, or local (Ollama) provider in{' '}
            <Link to="/settings">Settings → Providers</Link>. Until then, chat returns a clear error instead of a fake answer.
          </div>
        </div>
      ) : null}

      <div className="grid grid-4">
        <div className="stat">
          <div className="value">{status?.counts?.conversations ?? 0}</div>
          <div className="key">Conversations</div>
        </div>
        <div className="stat">
          <div className="value">{status?.memory?.count ?? 0}</div>
          <div className="key">Memories</div>
        </div>
        <div className="stat">
          <div className="value">{status?.counts?.files ?? 0}</div>
          <div className="key">Files</div>
        </div>
        <div className="stat">
          <div className="value">{status?.counts?.plugins ?? 0}</div>
          <div className="key">Active plugins</div>
        </div>
      </div>

      <div className="grid grid-3">
        <Link to="/memory" className="card">
          <div className="icon-tile"><BrainIcon /></div>
          <h4>Long-term memory</h4>
          <p>
            {status?.memory?.paused
              ? 'Memory collection is paused. Nothing new is being stored.'
              : `${status?.memory?.count ?? 0} approved memories. Review, edit or delete anything.`}
          </p>
          <span className="tiny" style={{ color: 'var(--violet-2)' }}>Open memory <ChevronRight size={11} /></span>
        </Link>
        <Link to="/voice" className="card">
          <div className="icon-tile cyan"><WaveIcon /></div>
          <h4>Voice</h4>
          <p>
            {prefs?.voice?.muted ? 'Muted. Tap to choose a voice and unmute.' : `${prefs?.voice?.accent || 'British'} accent · ${Number(prefs?.voice?.rate || 1).toFixed(1)}× speed`}
          </p>
          <span className="tiny" style={{ color: 'var(--violet-2)' }}>Voice settings <ChevronRight size={11} /></span>
        </Link>
        <Link to="/vision" className="card">
          <div className="icon-tile ok"><ImageIcon /></div>
          <h4>Vision & files</h4>
          <p>{status?.counts?.files ? `${status.counts.files} files available for analysis and questions.` : 'Upload a photo, screenshot or document to begin.'}</p>
          <span className="tiny" style={{ color: 'var(--violet-2)' }}>Open vision <ChevronRight size={11} /></span>
        </Link>
      </div>

      <div className="grid grid-2">
        <div className="panel panel-pad">
          <div className="panel-head">
            <h3>Working right now</h3>
            <div className="spacer" />
            <span className="badge">{ready.length}</span>
          </div>
          <div className="stack-sm">
            {ready.slice(0, 6).map((f) => (
              <div key={f.id} className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                <span className="small">{f.label}</span>
                <span className="pill ok" style={{ fontSize: 10 }}><span className="dot" />Ready</span>
              </div>
            ))}
            {!ready.length ? <span className="muted small">Add a provider to unlock intelligence features.</span> : null}
          </div>
        </div>

        <div className="panel panel-pad">
          <div className="panel-head">
            <h3>Needs your input</h3>
          </div>
          {attention.length ? (
            <div className="stack-sm">
              {attention.map((f) => (
                <div key={f.id} className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                  <span className="small">{f.label}</span>
                  <span className="pill warn" style={{ fontSize: 10 }}>{f.detail.length > 40 ? `${f.detail.slice(0, 38)}…` : f.detail}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="row" style={{ gap: 8 }}>
              <span className="pill ok"><span className="dot" />Everything configured</span>
            </div>
          )}
          <div className="divider" style={{ marginTop: 12 }} />
          <div className="row">
            <Link to="/settings" className="btn btn-sm">Settings</Link>
            <Link to="/plugins" className="btn btn-sm"><PuzzleIcon size={14} /> Plugins</Link>
            <Link to="/research" className="btn btn-sm"><GlobeIcon size={14} /> Research</Link>
            <Link to="/phone" className="btn btn-sm"><PhoneIcon size={14} /> Phone</Link>
          </div>
        </div>
      </div>

      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>Quick start</h3>
        </div>
        <div className="grid grid-4">
          {[
            { to: '/eva', icon: <ChatIcon />, title: 'Talk', sub: 'Streaming conversation' },
            { to: '/conversations', icon: <ConversationsIcon />, title: 'History', sub: 'Every conversation' },
            { to: '/research', icon: <GlobeIcon />, title: 'Research', sub: 'Cited answers' },
            { to: '/plugins', icon: <PuzzleIcon />, title: 'Tools', sub: 'Plugins & MCP' },
          ].map((q) => (
            <Link key={q.to} to={q.to} className="card" style={{ padding: 14 }}>
              <div className="icon-tile">{q.icon}</div>
              <h4>{q.title}</h4>
              <p>{q.sub}</p>
            </Link>
          ))}
        </div>
      </div>

      {companion ? <CompanionMode onClose={() => setCompanion(false)} /> : null}
    </div>
  );
}
