import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import { useApp } from '../../state/AppContext';
import { Field, Modal } from '../UI';
import { AlertIcon, CheckIcon, CpuIcon, KeyIcon, PlusIcon, RefreshIcon, TrashIcon } from '../Icons';

const KINDS = [
  { key: 'openai', label: 'OpenAI-compatible', base: 'https://api.openai.com/v1', hint: 'OpenAI, Groq, Together, OpenRouter, Mistral, DeepSeek — any /chat/completions API.' },
  { key: 'anthropic', label: 'Anthropic', base: 'https://api.anthropic.com/v1', hint: 'Claude models. Tool calling runs through OpenAI-compatible providers.' },
  { key: 'custom', label: 'Custom OpenAI-compatible', base: '', hint: 'A self-hosted or regional gateway that speaks the OpenAI API.' },
  { key: 'ollama', label: 'Local runtime (Ollama / llama.cpp)', base: 'http://host.docker.internal:11434', hint: 'GGUF models served locally. No API key. Manage models in Offline Intelligence.' },
];

const TASK_HELP = {
  chat: 'Everyday conversation',
  reasoning: 'Complex problems',
  vision: 'Images & screenshots',
  coding: 'Programming',
  translation: 'Translation',
  summarisation: 'Documents',
  research: 'Research & sources',
};

export default function ProvidersPanel() {
  const { toast, refreshStatus } = useApp();
  const [providers, setProviders] = useState([]);
  const [routes, setRoutes] = useState({});
  const [tasks, setTasks] = useState([]);
  const [integrations, setIntegrations] = useState([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ kind: 'openai', label: '', baseUrl: 'https://api.openai.com/v1', apiKey: '', models: '', defaultModel: '' });
  const [testing, setTesting] = useState(null);
  const [searchForm, setSearchForm] = useState({ brave: '', tavily: '' });

  const load = async () => {
    try {
      const [p, r, i] = await Promise.all([
        api.get('/providers'),
        api.get('/providers/routes/config'),
        api.get('/providers/integrations'),
      ]);
      setProviders(p.providers);
      setRoutes(r.routes);
      setTasks(r.tasks);
      setIntegrations(i.integrations);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const add = async () => {
    try {
      const payload = {
        kind: form.kind,
        label: form.label || KINDS.find((k) => k.key === form.kind)?.label,
        baseUrl: form.baseUrl,
        apiKey: form.apiKey,
        models: form.models.split(',').map((m) => m.trim()).filter(Boolean),
        defaultModel: form.defaultModel || form.models.split(',')[0]?.trim() || null,
      };
      const data = await api.post('/providers', payload);
      setAdding(false);
      setForm({ kind: 'openai', label: '', baseUrl: 'https://api.openai.com/v1', apiKey: '', models: '', defaultModel: '' });
      await load();
      refreshStatus();
      toast(`${data.provider.label} added.`, 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const test = async (provider) => {
    setTesting(provider.id);
    try {
      const res = await api.post(`/providers/${provider.id}/test`);
      toast(`${res.models.length} models found.`, 'ok');
      await load();
      refreshStatus();
    } catch (err) {
      toast(err.message, 'error');
      await load();
    } finally {
      setTesting(null);
    }
  };

  const setDefault = async (provider, model) => {
    try {
      await api.patch(`/providers/${provider.id}`, { defaultModel: model });
      await load();
      refreshStatus();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const remove = async (provider) => {
    try {
      await api.del(`/providers/${provider.id}`);
      await load();
      refreshStatus();
      toast('Provider removed.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const saveRoute = async (task, providerId, model) => {
    const next = { ...routes, [task]: providerId ? { providerId, model } : null };
    setRoutes(next);
    try {
      const payload = Object.fromEntries(Object.entries(next).filter(([, v]) => v?.providerId));
      await api.put('/providers/routes/config', { routes: payload });
      refreshStatus();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const saveSearch = async (kind) => {
    try {
      await api.put(`/providers/integrations/${kind}`, { apiKey: searchForm[kind] });
      setSearchForm({ ...searchForm, [kind]: '' });
      await load();
      toast(`${kind === 'brave' ? 'Brave' : 'Tavily'} key saved.`, 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="stack">
      <div className="spread">
        <div>
          <h3 className="h3">AI providers</h3>
          <p className="muted small">Keys are encrypted with AES-256-GCM on the server and never returned to the browser.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
          <PlusIcon size={14} /> Add provider
        </button>
      </div>

      {providers.length ? (
        <div className="stack-sm">
          {providers.map((p) => (
            <div key={p.id} className="panel panel-pad">
              <div className="spread">
                <div className="row" style={{ alignItems: 'flex-start' }}>
                  <div className="icon-tile"><CpuIcon /></div>
                  <div>
                    <div className="row">
                      <strong>{p.label}</strong>
                      <span className="badge">{p.kind}</span>
                      {p.managed ? <span className="badge">environment</span> : null}
                      {p.lastStatus?.ok ? <span className="pill ok" style={{ fontSize: 10 }}><span className="dot" />Reachable</span> : null}
                      {p.lastStatus && !p.lastStatus.ok ? <span className="pill bad" style={{ fontSize: 10 }}>Unreachable</span> : null}
                    </div>
                    <div className="tiny muted mono" style={{ marginTop: 2 }}>{p.baseUrl}</div>
                    <div className="tiny muted" style={{ marginTop: 2 }}>
                      <KeyIcon size={11} /> {p.hasKey ? p.apiKeyMasked : p.kind === 'ollama' ? 'no key needed' : 'no key'} · {p.models.length} models
                    </div>
                    {p.managed ? (
                      <div className="tiny muted" style={{ marginTop: 2 }}>Configured by the environment. Test it, or pick its default model here.</div>
                    ) : null}
                    {p.lastStatus?.error ? <div className="tiny" style={{ color: 'var(--danger)', marginTop: 4 }}>{p.lastStatus.error}</div> : null}
                  </div>
                </div>
                <div className="row">
                  <button type="button" className="btn btn-sm" onClick={() => test(p)} disabled={testing === p.id}>
                    <RefreshIcon size={12} /> {testing === p.id ? 'Testing…' : 'Test'}
                  </button>
                  {p.managed ? null : (
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(p)}><TrashIcon size={12} /></button>
                  )}
                </div>
              </div>
              {p.models.length ? (
                <div className="row" style={{ marginTop: 12 }}>
                  <span className="label">Default model</span>
                  <select className="select" style={{ maxWidth: 340 }} value={p.defaultModel || ''} onChange={(e) => setDefault(p, e.target.value)}>
                    {p.models.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <div className="notice warn">
          <AlertIcon size={18} /> No provider configured. EVA will clearly refuse to answer instead of faking a response.
        </div>
      )}

      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>Task routing</h3>
        </div>
        <p className="small muted" style={{ marginBottom: 12 }}>
          Pick which provider and model handles each kind of work. Unset tasks use your default provider.
        </p>
        <div className="stack-sm">
          {tasks.map((task) => {
            const route = routes[task];
            const provider = providers.find((p) => p.id === route?.providerId);
            return (
              <div key={task} className="row" style={{ gap: 10 }}>
                <span className="small" style={{ width: 150, flex: 'none' }}>{TASK_HELP[task] || task}</span>
                <select
                  className="select"
                  style={{ flex: 1, minWidth: 140 }}
                  value={route?.providerId || ''}
                  onChange={(e) => {
                    const nextProvider = providers.find((p) => p.id === e.target.value);
                    saveRoute(task, e.target.value, nextProvider?.defaultModel || nextProvider?.models?.[0] || '');
                  }}
                >
                  <option value="">Default provider</option>
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
                <select
                  className="select"
                  style={{ flex: 1, minWidth: 140 }}
                  value={route?.model || ''}
                  onChange={(e) => saveRoute(task, route.providerId, e.target.value)}
                  disabled={!provider}
                >
                  <option value="">Provider default</option>
                  {(provider?.models || []).map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      </div>

      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>Research search</h3>
        </div>
        <p className="small muted" style={{ marginBottom: 12 }}>
          Live search powers cited research. Without a key, EVA answers from her own knowledge and labels it unverified.
        </p>
        <div className="grid grid-2">
          {['brave', 'tavily'].map((kind) => {
            const info = integrations.find((i) => i.kind === kind);
            return (
              <div key={kind} className="stack-sm">
                <Field label={`${kind === 'brave' ? 'Brave Search' : 'Tavily'} API key`} hint={info?.preview ? `Saved: ${info.preview}` : 'Not configured'}>
                  <input
                    className="input"
                    type="password"
                    value={searchForm[kind]}
                    onChange={(e) => setSearchForm({ ...searchForm, [kind]: e.target.value })}
                    placeholder="Paste key"
                    autoComplete="off"
                  />
                </Field>
                <div className="row">
                  <button type="button" className="btn btn-sm" onClick={() => saveSearch(kind)} disabled={!searchForm[kind]}>
                    <CheckIcon size={12} /> Save key
                  </button>
                  {info?.configured ? <span className="pill ok" style={{ fontSize: 10 }}><span className="dot" />Configured</span> : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {adding ? (
        <Modal
          title="Add AI provider"
          onClose={() => setAdding(false)}
          footer={
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setAdding(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={add}>Add provider</button>
            </div>
          }
        >
          <div className="stack">
            <Field label="Type">
              <select
                className="select"
                value={form.kind}
                onChange={(e) => {
                  const kind = KINDS.find((k) => k.key === e.target.value);
                  setForm({ ...form, kind: e.target.value, baseUrl: kind?.base || '' });
                }}
              >
                {KINDS.map((k) => (
                  <option key={k.key} value={k.key}>{k.label}</option>
                ))}
              </select>
            </Field>
            <p className="tiny muted">{KINDS.find((k) => k.key === form.kind)?.hint}</p>
            <Field label="Label">
              <input className="input" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="e.g. OpenAI, Groq, My server" />
            </Field>
            <Field label="Base URL">
              <input className="input" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} placeholder="https://api.openai.com/v1" />
            </Field>
            {form.kind !== 'ollama' ? (
              <Field label="API key" hint="Stored encrypted. Never shown again in full.">
                <input className="input" type="password" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} placeholder="sk-…" autoComplete="off" />
              </Field>
            ) : (
              <div className="notice info">Local runtimes need no key. Use Offline Intelligence to install GGUF models.</div>
            )}
            <Field label="Models (comma separated, optional)" hint="Leave empty and use Test to discover models.">
              <input className="input" value={form.models} onChange={(e) => setForm({ ...form, models: e.target.value })} placeholder="gpt-4o-mini, gpt-4o" />
            </Field>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
