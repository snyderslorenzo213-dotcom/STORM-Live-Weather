import React from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { useApp } from './state/AppContext';
import AuthScreen from './components/AuthScreen';
import Layout from './components/Layout';
import Home from './pages/Home';
import Eva from './pages/Eva';
import Conversations from './pages/Conversations';
import Memory from './pages/Memory';
import Voice from './pages/Voice';
import Vision from './pages/Vision';
import Research from './pages/Research';
import Plugins from './pages/Plugins';
import Phone from './pages/Phone';
import Settings from './pages/Settings';

function Splash() {
  return (
    <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center' }}>
      <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'center' }}>
        <div className="brand-mark" style={{ width: 54, height: 54, borderRadius: 16 }} />
        <div>
          <div className="brand-name" style={{ fontSize: 22, letterSpacing: '0.28em' }}>EVA</div>
          <div className="tiny muted" style={{ marginTop: 6 }}>Waking up…</div>
        </div>
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="page">
      <div className="panel panel-pad center">
        <h2 className="h2">This screen does not exist</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          The page you tried to open is not part of EVA.
        </p>
        <Link to="/" className="btn btn-primary" style={{ marginTop: 16 }}>
          Back to Home
        </Link>
      </div>
    </div>
  );
}

export default function App() {
  const { booting, user } = useApp();
  if (booting) return <Splash />;
  if (!user) return <AuthScreen />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/eva" element={<Eva />} />
        <Route path="/conversations" element={<Conversations />} />
        <Route path="/memory" element={<Memory />} />
        <Route path="/voice" element={<Voice />} />
        <Route path="/vision" element={<Vision />} />
        <Route path="/research" element={<Research />} />
        <Route path="/plugins" element={<Plugins />} />
        <Route path="/phone" element={<Phone />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
