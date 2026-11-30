import React, { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useApp } from '../state/AppContext';
import {
  ArchiveIcon,
  BrainIcon,
  ChatIcon,
  ConversationsIcon,
  CpuIcon,
  HomeIcon,
  ImageIcon,
  MicIcon,
  MoreIcon,
  PhoneIcon,
  PuzzleIcon,
  SearchIcon,
  SettingsIcon,
} from './Icons';

export const NAV = [
  { to: '/', key: 'nav.home', Icon: HomeIcon, end: true },
  { to: '/eva', key: 'nav.eva', Icon: ChatIcon },
  { to: '/conversations', key: 'nav.conversations', Icon: ConversationsIcon },
  { to: '/memory', key: 'nav.memory', Icon: BrainIcon },
  { to: '/voice', key: 'nav.voice', Icon: MicIcon },
  { to: '/vision', key: 'nav.vision', Icon: ImageIcon },
  { to: '/research', key: 'nav.research', Icon: SearchIcon },
  { to: '/plugins', key: 'nav.plugins', Icon: PuzzleIcon },
  { to: '/phone', key: 'nav.phone', Icon: PhoneIcon },
  { to: '/settings', key: 'nav.settings', Icon: SettingsIcon },
];

const MOBILE = ['/', '/eva', '/memory', '/voice'];

export default function Layout() {
  const { t, status, prefs, user, toasts } = useApp();
  const location = useLocation();
  const [sheet, setSheet] = useState(false);

  const active = NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)));
  const modelLabel = status?.chatRoute ? status.chatRoute.model : null;

  return (
    <div className="app-shell">
      <aside className="rail">
        <div className="brand">
          <div className="brand-mark" />
          <div>
            <div className="brand-name">{prefs?.evaName || 'EVA'}</div>
            <div className="brand-sub">Personal AI</div>
          </div>
        </div>

        {NAV.map(({ to, key, Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
            <Icon />
            <span>{t(key)}</span>
            {to === '/phone' && status?.counts?.pendingActions > 0 ? <span className="nav-badge">{status.counts.pendingActions}</span> : null}
          </NavLink>
        ))}

        <div className="rail-foot">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className={`pill ${status?.ready ? 'ok' : 'warn'}`} style={{ fontSize: 10 }}>
              <span className="dot" />
              {status?.ready ? (status.chatRoute?.kind === 'ollama' ? 'Local' : 'Cloud') : 'No provider'}
            </span>
          </div>
          <div style={{ marginTop: 8 }}>{user?.displayName} · v{status?.version || '1.0.0'}</div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div>
            <h1>{active ? t(active.key) : 'EVA'}</h1>
            <div className="topbar-sub">
              {status?.ready ? `${modelLabel} · ${status.chatRoute?.provider}` : 'Connect an AI provider to begin'}
            </div>
          </div>
          <div className="topbar-spacer" />
          <span className={`pill ${status?.ready ? 'ok' : 'warn'}`} title="AI connection">
            <span className="dot" />
            {status?.ready ? (status.local?.online && status.chatRoute?.kind === 'ollama' ? 'Local model' : 'Connected') : 'Not connected'}
          </span>
          <span className="pill plain" title="Current model">
            <CpuIcon size={13} />
            {modelLabel || 'No model'}
          </span>
        </header>

        <Outlet />

        <nav className="mobile-nav">
          {MOBILE.map((path) => {
            const item = NAV.find((n) => n.to === path);
            const isActive = item.end ? location.pathname === item.to : location.pathname.startsWith(item.to);
            return (
              <NavLink key={path} to={path} className={isActive ? 'active' : ''}>
                <item.Icon />
                <span>{t(item.key)}</span>
              </NavLink>
            );
          })}
          <button type="button" onClick={() => setSheet(true)} className={NAV.slice(5).some((n) => location.pathname.startsWith(n.to)) ? 'active' : ''}>
            <MoreIcon />
            <span>{t('nav.more')}</span>
          </button>
        </nav>
      </div>

      {sheet ? (
        <>
          <div className="sheet-backdrop" onClick={() => setSheet(false)} />
          <div className="sheet">
            {NAV.map(({ to, key, Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) => (isActive ? 'active' : '')}
                onClick={() => setSheet(false)}
              >
                <Icon />
                <span>{t(key)}</span>
              </NavLink>
            ))}
            <div style={{ gridColumn: '1 / -1', textAlign: 'center', marginTop: 4 }}>
              <span className="tiny muted">
                <ArchiveIcon size={12} /> {user?.displayName} · {status?.version ? `v${status.version}` : ''}
              </span>
            </div>
          </div>
        </>
      ) : null}

      {toasts.length ? (
        <div className="toast-wrap">
          {toasts.map((toast) => (
            <div key={toast.id} className={`toast ${toast.type}`}>
              {toast.message}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
