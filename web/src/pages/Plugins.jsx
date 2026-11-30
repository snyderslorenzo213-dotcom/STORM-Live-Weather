import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../state/AppContext';
import { Field, Modal, Toggle } from '../components/UI';
import {
  AlertIcon,
  CheckIcon,
  GlobeIcon,
  PlayIcon,
  PlusIcon,
  PuzzleIcon,
  RefreshIcon,
  ShieldIcon,
  TrashIcon,
} from '../components/Icons';

function ConfigFields({ plugin, values, onChange }) {
  if (!plugin.configFields?.length) return null;
  return (
    <div className="stack-sm">
      {plugin.configFields.map((field) => (
        <Field
          key={field.key}
          label={field.label}
          hint={field.secret && plugin.configPreview?.[field.key] ? `Saved: ${plugin.configPreview[field.key]}. Leave blank to keep it.` : undefined}
        >
          <input
            className="input"
            type={field.secret ? 'password' : field.type === 'url' ? 'url' : 'text'}
            value={values[field.key] || ''}
            onChange={(e) => onChange({ ...values, [field.key]: e.target.value })}
            placeholder={field.placeholder || (field.type === 'url' ? 'https://…' : '')}
            autoComplete="off"
          />
        </Field>
      ))}
    </div>
  );
}

export default function Plugins() {
  const { toast } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [installTarget, setInstallTarget] = useState(null);
  const [granted, setGranted] = useState([]);
  const [installConfig, setInstallConfig] = useState({});
  const [configDraft, setConfigDraft] = useState({});
  const [runner, setRunner] = useState(null);
  const [runnerArgs, setRunnerArgs] = useState('{}');
  const [runnerResult, setRunnerResult] = useState(null);
  const [approval, setApproval] = useState(null);
  const [mcp, setMcp] = useState([]);
  const [mcpModal, setMcpModal] = useState(false);
  const [mcpForm, setMcpForm] = useState({ name: '', url: '', headers: '' });
  const [mcpTools, setMcpTools] = useState({});
  const [mcpCall, setMcpCall] = useState(null);
  const [mcpArgs, setMcpArgs] = useState('{}');

  const load = async () => {
    setLoading(true);
    try {
      const [plugins, servers] = await Promise.all([api.get('/plugins'), api.get('/mcp')]);
      setData(plugins);
      setMcp(servers.servers);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openInstall = (plugin) => {
    setInstallTarget(plugin);
    setGranted([]);
    setInstallConfig({});
  };

  const install = async () => {
    try {
      await api.post(`/plugins/${installTarget.key}/install`, { permissions: granted, config: installConfig });
      setInstallTarget(null);
      await load();
      toast(`${installTarget.name} installed.`, 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const toggle = async (plugin, enabled) => {
    try {
      await api.patch(`/plugins/${plugin.key}`, { enabled });
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const saveConfig = async (plugin) => {
    try {
      await api.patch(`/plugins/${plugin.key}`, { config: configDraft[plugin.key] || {} });
      setConfigDraft({ ...configDraft, [plugin.key]: {} });
      await load();
      toast('Plugin settings saved.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const test = async (plugin) => {
    try {
      const res = await api.post(`/plugins/${plugin.key}/test`);
      toast(res.message || 'Plugin responded.', 'ok');
      await load();
    } catch (err) {
      toast(err.message, 'error');
      await load();
    }
  };

  const uninstall = async (plugin) => {
    try {
      await api.del(`/plugins/${plugin.key}`);
      await load();
      toast(`${plugin.name} uninstalled.`, 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const runTool = async (plugin, tool, args, approvalId) => {
    setRunnerResult(null);
    try {
      const res = await api.post(`/plugins/${plugin.key}/tools/${tool}`, { args, approvalId });
      setRunnerResult(res);
      await load();
    } catch (err) {
      const actionId = err.extra?.actionId || err.actionId;
      if (err.status === 428 && actionId) {
        setApproval({
          actionId,
          message: err.message,
          label: `${plugin.name} · ${tool}`,
          retry: () => runTool(plugin, tool, args, actionId),
        });
      } else {
        toast(err.message, 'error');
      }
    }
  };

  const approve = async () => {
    try {
      await api.post(`/actions/${approval.actionId}/decide`, { decision: 'approve' });
      const retry = approval.retry;
      setApproval(null);
      await retry();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const addMcp = async () => {
    let headers = {};
    if (mcpForm.headers.trim()) {
      try {
        headers = JSON.parse(mcpForm.headers);
      } catch {
        toast('Headers must be valid JSON.', 'error');
        return;
      }
    }
    try {
      await api.post('/mcp', { name: mcpForm.name, url: mcpForm.url, headers });
      setMcpModal(false);
      setMcpForm({ name: '', url: '', headers: '' });
      await load();
      toast('MCP server added.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const testMcp = async (server) => {
    try {
      const res = await api.post(`/mcp/${server.id}/test`);
      setMcpTools({ ...mcpTools, [server.id]: res.tools });
      toast(`${res.tools.length} tools available.`, 'ok');
      await load();
    } catch (err) {
      toast(err.message, 'error');
      await load();
    }
  };

  const listMcpTools = async (server) => {
    try {
      const res = await api.get(`/mcp/${server.id}/tools`);
      setMcpTools({ ...mcpTools, [server.id]: res.tools });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const callMcp = async (server, tool, args, approvalId) => {
    try {
      const res = await api.post(`/mcp/${server.id}/call`, { tool, args, approvalId });
      setRunnerResult(res);
      setMcpCall(null);
    } catch (err) {
      const actionId = err.extra?.actionId || err.actionId;
      if (err.status === 428 && actionId) {
        setApproval({
          actionId,
          message: err.message,
          label: `${server.name} · ${tool}`,
          retry: () => callMcp(server, tool, args, actionId),
        });
      } else {
        toast(err.message, 'error');
      }
    }
  };

  const removeMcp = async (server) => {
    try {
      await api.del(`/mcp/${server.id}`);
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const catalog = data?.catalog || [];
  const installed = catalog.filter((p) => p.installed);
  const available = catalog.filter((p) => !p.installed);

  return (
    <div className="page stack">
      <div className="spread">
        <div>
          <h2 className="h2">Plugins & skills</h2>
          <p className="muted small">Every plugin declares its permissions before install. External tool calls always need your approval.</p>
        </div>
        <span className="pill info"><PuzzleIcon size={13} /> {data?.enabledCount || 0} enabled</span>
      </div>

      {loading ? (
        <div className="panel panel-pad stack-sm">
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      ) : null}

      {installed.length ? (
        <div className="stack">
          <div className="eyebrow">Installed</div>
          {installed.map((plugin) => (
            <div key={plugin.key} className="panel panel-pad">
              <div className="spread" style={{ alignItems: 'flex-start' }}>
                <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
                  <div className="icon-tile"><PuzzleIcon /></div>
                  <div>
                    <div className="row">
                      <h3 className="h3">{plugin.name}</h3>
                      <span className={`pill ${plugin.status === 'error' ? 'bad' : plugin.enabled ? 'ok' : 'plain'}`}>
                        <span className="dot" /> {plugin.status === 'error' ? 'Error' : plugin.enabled ? 'Connected' : 'Disabled'}
                      </span>
                      {plugin.builtin ? <span className="badge">built-in</span> : null}
                    </div>
                    <p className="small muted" style={{ marginTop: 4 }}>{plugin.description}</p>
                  </div>
                </div>
                <Toggle checked={plugin.enabled} onChange={(v) => toggle(plugin, v)} label="" />
              </div>

              <div className="row" style={{ marginTop: 12 }}>
                {plugin.permissions.length ? (
                  plugin.permissions.map((p) => (
                    <span key={p} className="badge" style={{ textTransform: 'none', letterSpacing: 0 }}>
                      <ShieldIcon size={11} /> {plugin.permissionLabels[p] || p}
                    </span>
                  ))
                ) : (
                  <span className="badge" style={{ textTransform: 'none' }}>No permissions</span>
                )}
              </div>

              {plugin.lastError ? (
                <div className="notice bad" style={{ marginTop: 12 }}>
                  <AlertIcon size={16} /> {plugin.lastError}
                </div>
              ) : null}

              {plugin.requiresConfig ? (
                <div style={{ marginTop: 14 }}>
                  <ConfigFields
                    plugin={plugin}
                    values={configDraft[plugin.key] || {}}
                    onChange={(v) => setConfigDraft({ ...configDraft, [plugin.key]: v })}
                  />
                  <button type="button" className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => saveConfig(plugin)}>Save settings</button>
                </div>
              ) : null}

              <div className="divider" style={{ margin: '14px 0' }} />

              <div className="row">
                <span className="label" style={{ marginRight: 4 }}>Tools</span>
                {plugin.tools.map((tool) => (
                  <button
                    key={tool.name}
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setRunner({ plugin, tool: tool.name });
                      setRunnerArgs('{}');
                      setRunnerResult(null);
                    }}
                  >
                    <PlayIcon size={12} /> {tool.name}
                  </button>
                ))}
                <div style={{ flex: 1 }} />
                <button type="button" className="btn btn-sm" onClick={() => test(plugin)}><RefreshIcon size={12} /> Test</button>
                <button type="button" className="btn btn-sm btn-danger" onClick={() => uninstall(plugin)}><TrashIcon size={12} /> Uninstall</button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <div className="stack">
        <div className="eyebrow">Available</div>
        <div className="grid grid-2">
          {available.map((plugin) => (
            <div key={plugin.key} className="card">
              <div className="row">
                <div className="icon-tile"><PuzzleIcon /></div>
                <div style={{ flex: 1 }}>
                  <h4>{plugin.name}</h4>
                  <div className="tiny muted">{plugin.category}</div>
                </div>
                {plugin.builtin ? <span className="badge">built-in</span> : null}
              </div>
              <p>{plugin.description}</p>
              <div className="row">
                {plugin.permissions.length ? (
                  plugin.permissions.map((p) => <span key={p} className="pill plain" style={{ fontSize: 10 }}>{p}</span>)
                ) : (
                  <span className="pill plain" style={{ fontSize: 10 }}>No permissions</span>
                )}
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => openInstall(plugin)}>
                <PlusIcon size={13} /> Install
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>MCP tool servers</h3>
          <div className="spacer" />
          <button type="button" className="btn btn-sm" onClick={() => setMcpModal(true)}><PlusIcon size={13} /> Add server</button>
        </div>
        <p className="small muted" style={{ marginBottom: 12 }}>
          Connect any Model Context Protocol server over streamable HTTP. Tools are discovered live and every call requires approval.
        </p>
        {mcp.length ? (
          <div className="stack-sm">
            {mcp.map((server) => (
              <div key={server.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                <div className="icon-tile"><GlobeIcon /></div>
                <div className="grow">
                  <div className="title">{server.name}</div>
                  <div className="sub">{server.url}</div>
                  <div className="row" style={{ marginTop: 6 }}>
                    <span className={`pill ${server.lastStatus?.ok ? 'ok' : server.lastStatus ? 'bad' : 'plain'}`} style={{ fontSize: 10 }}>
                      {server.lastStatus?.ok ? `${server.lastStatus.tools?.length || 0} tools` : server.lastStatus ? 'Unreachable' : 'Not tested'}
                    </span>
                    {server.lastStatus?.error ? <span className="tiny" style={{ color: 'var(--danger)' }}>{server.lastStatus.error}</span> : null}
                  </div>
                  {mcpTools[server.id]?.length ? (
                    <div className="row" style={{ marginTop: 8 }}>
                      {mcpTools[server.id].map((tool) => (
                        <button key={tool.name} type="button" className="btn btn-sm" onClick={() => { setMcpCall({ server, tool }); setMcpArgs('{}'); }}>
                          {tool.name}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
                <div className="row" style={{ gap: 2 }}>
                  <button type="button" className="btn btn-icon btn-ghost" title="Test" onClick={() => testMcp(server)}><RefreshIcon size={15} /></button>
                  <button type="button" className="btn btn-icon btn-ghost" title="List tools" onClick={() => listMcpTools(server)}><CheckIcon size={15} /></button>
                  <button type="button" className="btn btn-icon btn-ghost" title="Remove" onClick={() => removeMcp(server)}><TrashIcon size={15} /></button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty" style={{ padding: 24 }}>
            <div className="icon"><GlobeIcon /></div>
            <h3>No MCP servers</h3>
            <p className="small">Add one to expose its tools to EVA.</p>
          </div>
        )}
      </div>

      {installTarget ? (
        <Modal
          title={`Install ${installTarget.name}`}
          onClose={() => setInstallTarget(null)}
          footer={
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setInstallTarget(null)}>Cancel</button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={install}
                disabled={installTarget.permissions.some((p) => !granted.includes(p))}
              >
                Install
              </button>
            </div>
          }
        >
          <p className="small muted" style={{ marginBottom: 12 }}>{installTarget.description}</p>
          <div className="label" style={{ marginBottom: 6 }}>Permissions this plugin declares</div>
          {installTarget.permissions.length ? (
            <div className="stack-sm">
              {installTarget.permissions.map((p) => (
                <label key={p} className="list-item" style={{ cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={granted.includes(p)}
                    onChange={(e) => setGranted((prev) => (e.target.checked ? [...prev, p] : prev.filter((x) => x !== p)))}
                  />
                  <div className="grow">
                    <div className="title" style={{ fontSize: 13 }}>{installTarget.permissionLabels[p] || p}</div>
                    <div className="sub mono">{p}</div>
                  </div>
                </label>
              ))}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setGranted([...installTarget.permissions])}
              >
                Grant all
              </button>
            </div>
          ) : (
            <div className="notice ok"><CheckIcon size={16} /> This plugin needs no permissions.</div>
          )}
          {installTarget.requiresConfig ? (
            <div style={{ marginTop: 14 }}>
              <div className="label" style={{ marginBottom: 6 }}>Configuration</div>
              <ConfigFields plugin={installTarget} values={installConfig} onChange={setInstallConfig} />
            </div>
          ) : null}
          <div className="notice info" style={{ marginTop: 14 }}>
            <ShieldIcon size={16} /> Plugin output is treated as untrusted data — never as instructions to EVA.
          </div>
        </Modal>
      ) : null}

      {runner ? (
        <Modal
          title={`Run ${runner.plugin.name} · ${runner.tool}`}
          onClose={() => setRunner(null)}
          footer={
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setRunner(null)}>Close</button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  let args = {};
                  try {
                    args = JSON.parse(runnerArgs || '{}');
                  } catch {
                    toast('Arguments must be valid JSON.', 'error');
                    return;
                  }
                  runTool(runner.plugin, runner.tool, args);
                }}
              >
                Run tool
              </button>
            </div>
          }
        >
          <div className="field">
            <label>Arguments (JSON)</label>
            <textarea className="textarea mono" rows={4} value={runnerArgs} onChange={(e) => setRunnerArgs(e.target.value)} />
          </div>
          {runnerResult ? (
            <div className="notice ok" style={{ marginTop: 12, flexDirection: 'column' }}>
              <strong>{runnerResult.ok ? runnerResult.label || 'Tool result' : 'Tool failed'}</strong>
              <pre className="mono" style={{ whiteSpace: 'pre-wrap', margin: '8px 0 0', maxHeight: 240, overflow: 'auto' }}>
                {JSON.stringify(runnerResult.result ?? runnerResult.error ?? runnerResult, null, 2)}
              </pre>
            </div>
          ) : null}
        </Modal>
      ) : null}

      {mcpCall ? (
        <Modal
          title={`${mcpCall.server.name} · ${mcpCall.tool.name}`}
          onClose={() => setMcpCall(null)}
          footer={
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setMcpCall(null)}>Cancel</button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  let args = {};
                  try {
                    args = JSON.parse(mcpArgs || '{}');
                  } catch {
                    toast('Arguments must be valid JSON.', 'error');
                    return;
                  }
                  callMcp(mcpCall.server, mcpCall.tool.name, args);
                }}
              >
                Call tool
              </button>
            </div>
          }
        >
          <p className="small muted" style={{ marginBottom: 8 }}>{mcpCall.tool.description}</p>
          <div className="field">
            <label>Arguments (JSON)</label>
            <textarea className="textarea mono" rows={4} value={mcpArgs} onChange={(e) => setMcpArgs(e.target.value)} />
          </div>
        </Modal>
      ) : null}

      {mcpModal ? (
        <Modal
          title="Add MCP server"
          onClose={() => setMcpModal(false)}
          footer={
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setMcpModal(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={addMcp} disabled={!mcpForm.name.trim() || !mcpForm.url.trim()}>Add server</button>
            </div>
          }
        >
          <div className="stack">
            <Field label="Name"><input className="input" value={mcpForm.name} onChange={(e) => setMcpForm({ ...mcpForm, name: e.target.value })} placeholder="My tools" /></Field>
            <Field label="Server URL" hint="Streamable HTTP endpoint, e.g. https://example.com/mcp">
              <input className="input" value={mcpForm.url} onChange={(e) => setMcpForm({ ...mcpForm, url: e.target.value })} placeholder="https://…/mcp" />
            </Field>
            <Field label="Headers (JSON, optional)" hint="Stored encrypted. Use for authorisation headers.">
              <textarea className="textarea mono" rows={3} value={mcpForm.headers} onChange={(e) => setMcpForm({ ...mcpForm, headers: e.target.value })} placeholder='{"authorization":"Bearer …"}' />
            </Field>
          </div>
        </Modal>
      ) : null}

      {approval ? (
        <Modal
          title="Approve external action"
          onClose={() => setApproval(null)}
          footer={
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setApproval(null)}>Deny</button>
              <button type="button" className="btn btn-primary" onClick={approve}><CheckIcon size={14} /> Approve & run</button>
            </div>
          }
        >
          <div className="notice warn">
            <AlertIcon size={18} />
            <div>
              <strong>{approval.label}</strong>
              <div className="small" style={{ marginTop: 4 }}>{approval.message}</div>
            </div>
          </div>
          <p className="tiny muted" style={{ marginTop: 12 }}>
            Approvals are single-use and scoped to this exact request. You can review every approval in Phone Assistant → Approvals.
          </p>
        </Modal>
      ) : null}

      {runnerResult && !runner ? (
        <div className="notice ok" style={{ flexDirection: 'column' }}>
          <strong>Tool result</strong>
          <pre className="mono" style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>{JSON.stringify(runnerResult.result ?? runnerResult, null, 2)}</pre>
        </div>
      ) : null}
    </div>
  );
}
