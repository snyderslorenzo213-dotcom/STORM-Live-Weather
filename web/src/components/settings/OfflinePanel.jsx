import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import { useApp } from '../../state/AppContext';
import { Field, Toggle } from '../UI';
import { AlertIcon, CheckIcon, CpuIcon, DownloadIcon, RefreshIcon, TrashIcon } from '../Icons';

function bytes(value) {
  if (!value) return '0 GB';
  const gb = value / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${(value / 1024 ** 2).toFixed(0)} MB`;
}

export default function OfflinePanel() {
  const { toast, refreshStatus } = useApp();
  const [status, setStatus] = useState(null);
  const [url, setUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [pulling, setPulling] = useState(null);
  const [progress, setProgress] = useState(null);

  const load = async () => {
    try {
      const data = await api.get('/local/status');
      setStatus(data);
      setUrl(data.runtimeUrl || '');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const saveRuntime = async () => {
    setSaving(true);
    try {
      const data = await api.post('/local/runtime', { baseUrl: url });
      toast(data.runtime.online ? 'Local runtime connected.' : 'Saved, but the runtime is not responding yet.', data.runtime.online ? 'ok' : 'error');
      await load();
      refreshStatus();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const pull = async (model) => {
    setPulling(model);
    setProgress({ percent: 0, status: 'starting' });
    try {
      const res = await fetch('/api/local/pull', {
        method: 'POST',
        headers: { 'x-eva-client': 'web', 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ model }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json?.error?.message || 'The download could not start.');
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n\n')) !== -1) {
          const raw = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          let event = 'message';
          const data = [];
          for (const line of raw.split('\n')) {
            if (line.startsWith('event:')) event = line.slice(6).trim();
            else if (line.startsWith('data:')) data.push(line.slice(5).trim());
          }
          if (!data.length) continue;
          const json = JSON.parse(data.join('\n'));
          if (event === 'progress') setProgress({ percent: json.percent ?? 0, status: json.status });
          else if (event === 'error') toast(json.message, 'error');
          else if (event === 'done') toast('Model installed and ready.', 'ok');
        }
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setPulling(null);
      setProgress(null);
      await load();
      refreshStatus();
    }
  };

  const selectModel = async (model) => {
    try {
      await api.post('/local/select', { model });
      toast('Local model selected.', 'ok');
      await load();
      refreshStatus();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const remove = async (model) => {
    try {
      await api.del(`/local/models/${encodeURIComponent(model)}`);
      await load();
      toast('Model deleted.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const preferLocal = async (value) => {
    try {
      await api.post('/local/prefer-local', { preferLocal: value });
      await load();
      refreshStatus();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const storage = status?.storage || { totalBytes: 0, freeBytes: 0 };
  const used = storage.totalBytes ? ((storage.totalBytes - storage.freeBytes) / storage.totalBytes) * 100 : 0;

  return (
    <div className="stack">
      <div className="notice info">
        <CpuIcon size={18} />
        <div>
          <strong>Offline intelligence runs on a local llama.cpp-compatible runtime.</strong>
          <div className="small" style={{ marginTop: 4 }}>
            {status?.note}
          </div>
        </div>
      </div>

      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>Local runtime</h3>
          <div className="spacer" />
          <span className={`pill ${status?.runtime?.online ? 'ok' : status?.configured ? 'bad' : 'warn'}`}>
            <span className="dot" />
            {status?.runtime?.online ? `Online${status.runtime.version ? ` · v${status.runtime.version}` : ''}` : status?.configured ? 'Not responding' : 'Not configured'}
          </span>
        </div>
        <p className="small muted" style={{ marginBottom: 12 }}>
          Point EVA at an Ollama or llama.cpp server. On Android this is the on-device engine; here it can be a runtime on your machine or a Termux install on the phone.
        </p>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1, minWidth: 240 }}>
            <label>Runtime URL</label>
            <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://192.168.1.20:11434" />
          </div>
          <button type="button" className="btn btn-primary" onClick={saveRuntime} disabled={saving || !url.trim()}>
            <RefreshIcon size={14} /> {saving ? 'Checking…' : 'Connect'}
          </button>
        </div>
        {status?.configured && !status?.runtime?.online ? (
          <div className="notice warn" style={{ marginTop: 12 }}>
            <AlertIcon size={16} /> Saved, but nothing answered. Start the runtime and make sure this container can reach it.
          </div>
        ) : null}
        {status?.runtime?.running?.length ? (
          <div className="notice ok" style={{ marginTop: 12 }}>
            <CpuIcon size={16} /> Loaded now: {status.runtime.running.map((m) => `${m.name} (${bytes(m.sizeBytes)})`).join(', ')}
          </div>
        ) : null}
        <div className="row" style={{ marginTop: 14 }}>
          <Toggle
            checked={!!status?.preferLocal}
            onChange={preferLocal}
            label="Prefer local intelligence when available"
            hint="Routes conversation to the local model instead of the cloud."
          />
        </div>
      </div>

      <div className="grid grid-2">
        <div className="panel panel-pad">
          <div className="panel-head">
            <h3>Installed models</h3>
            <div className="spacer" />
            <span className="badge">{status?.models?.length || 0}</span>
          </div>
          {status?.models?.length ? (
            <div className="stack-sm">
              {status.models.map((m) => (
                <div key={m.name} className="list-item">
                  <div className="icon-tile"><CpuIcon /></div>
                  <div className="grow">
                    <div className="title">{m.name}</div>
                    <div className="sub">
                      {bytes(m.sizeBytes)} · {m.parameters || 'unknown size'} {m.quantisation ? `· ${m.quantisation}` : ''}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 2 }}>
                    {status.selectedModel === m.name ? (
                      <span className="pill ok" style={{ fontSize: 10 }}><CheckIcon size={11} /> Selected</span>
                    ) : (
                      <button type="button" className="btn btn-sm" onClick={() => selectModel(m.name)}>Use</button>
                    )}
                    <button type="button" className="btn btn-icon btn-ghost" title="Delete" onClick={() => remove(m.name)}><TrashIcon size={14} /></button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty" style={{ padding: 24 }}>
              <div className="icon"><DownloadIcon /></div>
              <h3>No models installed</h3>
              <p className="small">{status?.configured ? 'Install one from the list on the right.' : 'Connect a runtime first.'}</p>
            </div>
          )}
        </div>

        <div className="panel panel-pad">
          <div className="panel-head">
            <h3>Device capacity</h3>
          </div>
          <div className="stack-sm">
            <div className="spread">
              <span className="small muted">Storage on the EVA host</span>
              <span className="small">{bytes(storage.freeBytes)} free of {bytes(storage.totalBytes)}</span>
            </div>
            <div className="meter"><span style={{ width: `${Math.min(100, used)}%` }} /></div>
            <div className="spread">
              <span className="small muted">Runtime memory</span>
              <span className="small">
                {bytes(status?.hostMemory?.freeBytes)} free of {bytes(status?.hostMemory?.totalBytes)}
              </span>
            </div>
            <div className="meter">
              <span
                style={{
                  width: `${status?.hostMemory?.totalBytes ? Math.min(100, ((status.hostMemory.totalBytes - status.hostMemory.freeBytes) / status.hostMemory.totalBytes) * 100) : 0}%`,
                }}
              />
            </div>
            <p className="tiny muted">
              Target device: ~6 GB RAM. Models above 4 GB are marked for 8 GB+ devices only. Android memory is managed by the native engine, not this page.
            </p>
          </div>
        </div>
      </div>

      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>Recommended for a 6 GB phone</h3>
        </div>
        <div className="grid grid-2">
          {(status?.recommended || []).map((model) => {
            const installed = status?.models?.some((m) => m.name === model.name || m.name.startsWith(model.name.split(':')[0]));
            return (
              <div key={model.name} className="card">
                <div className="row">
                  <div className="icon-tile"><CpuIcon /></div>
                  <div style={{ flex: 1 }}>
                    <h4>{model.label}</h4>
                    <div className="tiny muted">{model.size} download · {model.ram} RAM · {model.use}</div>
                  </div>
                </div>
                <p>{model.note}</p>
                <div className="row">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => pull(model.name)}
                    disabled={!status?.configured || !status?.runtime?.online || !!pulling || installed}
                  >
                    <DownloadIcon size={13} />
                    {installed ? 'Installed' : pulling === model.name ? 'Downloading…' : 'Install'}
                  </button>
                  <span className="tiny mono muted">{model.name}</span>
                </div>
                {pulling === model.name && progress ? (
                  <div className="stack-sm" style={{ marginTop: 4 }}>
                    <div className="meter"><span style={{ width: `${progress.percent || 0}%` }} /></div>
                    <span className="tiny muted">{progress.status} {progress.percent != null ? `· ${progress.percent}%` : ''}</span>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
        <div className="notice" style={{ marginTop: 14 }}>
          <AlertIcon size={16} />
          <span>
            EVA only reports local inference as available after the runtime answers and a model is installed and selected. Nothing here is simulated.
          </span>
        </div>
      </div>
    </div>
  );
}
