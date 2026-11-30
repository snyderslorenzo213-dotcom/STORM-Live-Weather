import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../state/AppContext';
import { Field } from '../components/UI';
import { AlertIcon, CheckIcon, PhoneIcon, PlayIcon, ShieldIcon, XIcon } from '../components/Icons';

const STATUS_STYLE = {
  pending: 'warn',
  approved: 'info',
  denied: 'bad',
  completed: 'ok',
  executed: 'ok',
  failed: 'bad',
};

export default function Phone() {
  const { toast } = useApp();
  const [capabilities, setCapabilities] = useState([]);
  const [platformNote, setPlatformNote] = useState('');
  const [actions, setActions] = useState([]);
  const [kind, setKind] = useState('open_app');
  const [payload, setPayload] = useState({});
  const [busy, setBusy] = useState(false);

  const bridge = typeof window !== 'undefined' ? window.EvaNative : null;
  const bridgeInfo = bridge
    ? {
        platform: typeof bridge.getPlatform === 'function' ? bridge.getPlatform() : 'android',
        version: typeof bridge.getVersion === 'function' ? bridge.getVersion() : null,
      }
    : null;

  const load = async () => {
    try {
      const [caps, list] = await Promise.all([api.get('/actions/capabilities'), api.get('/actions')]);
      setCapabilities(caps.capabilities);
      setPlatformNote(caps.platformNote);
      setActions(list.actions);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const selected = capabilities.find((c) => c.kind === kind);

  const propose = async () => {
    setBusy(true);
    try {
      await api.post('/actions/propose', { kind, payload });
      setPayload({});
      await load();
      toast('Action added to the approval queue.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const decide = async (action, decision) => {
    try {
      await api.post(`/actions/${action.id}/decide`, { decision });
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const execute = async (action) => {
    if (!bridge?.execute) {
      toast('This needs the EVA Android app — a browser cannot control your phone.', 'error');
      return;
    }
    try {
      const raw = bridge.execute(action.kind, JSON.stringify(action.payload || {}));
      let result = raw;
      if (typeof raw === 'string') {
        try {
          result = JSON.parse(raw);
        } catch {
          result = { message: raw };
        }
      }
      await api.post(`/actions/${action.id}/result`, { status: 'completed', result });
      await load();
      toast('Action handed to Android.', 'ok');
    } catch (err) {
      await api.post(`/actions/${action.id}/result`, { status: 'failed', result: { error: String(err) } });
      await load();
      toast(`Android reported: ${err}`, 'error');
    }
  };

  return (
    <div className="page stack">
      <div>
        <h2 className="h2">Phone Assistant</h2>
        <p className="muted small">
          Sensitive actions are always proposed, approved by you, then executed by the Android app. Nothing runs silently.
        </p>
      </div>

      <div className={`notice ${bridge ? 'ok' : 'warn'}`}>
        <PhoneIcon size={18} />
        <div>
          <strong>{bridge ? 'Android bridge connected.' : 'Native bridge not available in this browser.'}</strong>
          <div className="small" style={{ marginTop: 4 }}>
            {bridge
              ? `Running inside the EVA Android shell (${bridgeInfo.platform}${bridgeInfo.version ? ` · v${bridgeInfo.version}` : ''}). Approved actions can be executed.`
              : platformNote ||
                'You can propose and approve actions here, but execution requires the EVA Android app. This is honest by design — a website cannot open apps, send messages or make calls on your phone.'}
          </div>
        </div>
      </div>

      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>Propose an action</h3>
        </div>
        <div className="grid grid-2">
          <Field label="Action">
            <select className="select" value={kind} onChange={(e) => { setKind(e.target.value); setPayload({}); }}>
              {capabilities.map((c) => (
                <option key={c.kind} value={c.kind}>{c.title}</option>
              ))}
            </select>
          </Field>
          <div className="field">
            <label>Android permission</label>
            <div className="row" style={{ paddingTop: 6 }}>
              <span className="pill plain">{selected?.permission || 'none'}</span>
            </div>
          </div>
        </div>
        {selected?.description ? <p className="small muted" style={{ margin: '10px 0' }}>{selected.description}</p> : null}
        <div className="grid grid-2">
          {(selected?.payloadFields || []).map((field) => (
            <Field key={field.key} label={field.label}>
              <input
                className="input"
                value={payload[field.key] || ''}
                onChange={(e) => setPayload({ ...payload, [field.key]: e.target.value })}
                placeholder={field.placeholder || ''}
              />
            </Field>
          ))}
        </div>
        <div className="row" style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-primary" onClick={propose} disabled={busy}>
            <ShieldIcon size={15} /> Send for approval
          </button>
          <span className="tiny muted">Nothing is executed until you approve it.</span>
        </div>
      </div>

      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>Approvals & history</h3>
          <div className="spacer" />
          <span className="badge">{actions.filter((a) => a.status === 'pending').length} pending</span>
        </div>
        {actions.length ? (
          <div className="stack-sm">
            {actions.map((action) => (
              <div key={action.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                <div className="icon-tile"><ShieldIcon /></div>
                <div className="grow">
                  <div className="title">{action.title}</div>
                  <div className="sub">{new Date(action.created_at).toLocaleString()} · {action.kind}</div>
                  {action.payload && Object.keys(action.payload).length ? (
                    <pre className="mono tiny" style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap', opacity: 0.8 }}>
                      {JSON.stringify(action.payload)}
                    </pre>
                  ) : null}
                  {action.result?.message || action.result?.error ? (
                    <div className="tiny" style={{ marginTop: 4 }}>{action.result.message || action.result.error}</div>
                  ) : null}
                </div>
                <div className="row" style={{ gap: 4 }}>
                  <span className={`pill ${STATUS_STYLE[action.status] || 'plain'}`} style={{ fontSize: 10 }}>{action.status}</span>
                  {action.status === 'pending' ? (
                    <>
                      <button type="button" className="btn btn-icon btn-ghost" title="Approve" onClick={() => decide(action, 'approve')}><CheckIcon size={15} /></button>
                      <button type="button" className="btn btn-icon btn-ghost" title="Deny" onClick={() => decide(action, 'deny')}><XIcon size={15} /></button>
                    </>
                  ) : null}
                  {action.status === 'approved' ? (
                    <button type="button" className="btn btn-sm" onClick={() => execute(action)} disabled={!bridge}>
                      <PlayIcon size={12} /> Execute
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty" style={{ padding: 26 }}>
            <div className="icon"><ShieldIcon /></div>
            <h3>No actions yet</h3>
            <p className="small">Propose one above to see the approval flow.</p>
          </div>
        )}
      </div>

      <div className="stack">
        <div className="eyebrow">What EVA can request on Android</div>
        <div className="grid grid-3">
          {capabilities.map((c) => (
            <div key={c.kind} className="card">
              <div className="row">
                <div className="icon-tile"><PhoneIcon /></div>
                <div style={{ flex: 1 }}>
                  <h4>{c.title}</h4>
                  <div className="tiny muted mono">{c.permission}</div>
                </div>
              </div>
              <p>{c.description}</p>
              <span className="pill info" style={{ fontSize: 10 }}>Android app</span>
            </div>
          ))}
        </div>
      </div>

      <div className="notice">
        <AlertIcon size={16} />
        <span>
          Background restrictions: Android limits background microphones and app launches. EVA requests permissions at the moment of use and never records without an active, visible session.
        </span>
      </div>
    </div>
  );
}
