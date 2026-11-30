import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../state/AppContext';
import { Modal, Toggle } from '../components/UI';
import { BrainIcon, EditIcon, PinIcon, PlusIcon, SearchIcon, SparkIcon, TrashIcon } from '../components/Icons';

const KINDS = [
  { key: 'fact', label: 'Fact' },
  { key: 'preference', label: 'Preference' },
  { key: 'project', label: 'Project' },
  { key: 'decision', label: 'Decision' },
  { key: 'person', label: 'Person' },
  { key: 'routine', label: 'Routine' },
];

const EMPTY = { kind: 'fact', title: '', content: '', importance: 2, pinned: false };

export default function Memory() {
  const { prefs, updatePrefs, toast, refreshStatus } = useApp();
  const [memories, setMemories] = useState([]);
  const [stats, setStats] = useState({ total: 0, byKind: {} });
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [conversations, setConversations] = useState([]);
  const [summaryConversation, setSummaryConversation] = useState('');
  const [summarising, setSummarising] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, statsData] = await Promise.all([
        api.get(`/memories?search=${encodeURIComponent(search)}&kind=${kind}`),
        api.get('/memories/stats'),
      ]);
      setMemories(list.memories);
      setStats(statsData);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [search, kind, toast]);

  useEffect(() => {
    const timer = setTimeout(load, 200);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    api.get('/conversations').then((d) => setConversations(d.conversations)).catch(() => {});
  }, []);

  const save = async () => {
    try {
      if (dialog?.mode === 'edit') await api.patch(`/memories/${dialog.memory.id}`, form);
      else await api.post('/memories', form);
      setDialog(null);
      setForm(EMPTY);
      await load();
      refreshStatus();
      toast('Memory saved.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const remove = async () => {
    try {
      await api.del(`/memories/${dialog.memory.id}`);
      setDialog(null);
      await load();
      refreshStatus();
      toast('Memory deleted.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const togglePin = async (memory) => {
    try {
      await api.patch(`/memories/${memory.id}`, { pinned: !memory.pinned });
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const setPref = async (patch) => {
    try {
      await updatePrefs(patch);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const summarise = async () => {
    if (!summaryConversation) return;
    setSummarising(true);
    try {
      const data = await api.post('/memories/summarise', { conversationId: summaryConversation });
      toast(data.count ? `Added ${data.count} memories.` : 'Nothing new worth remembering.', data.count ? 'ok' : 'info');
      await load();
      refreshStatus();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSummarising(false);
    }
  };

  const paused = prefs?.memoryPaused;

  return (
    <div className="page stack">
      <div className="spread">
        <div>
          <h2 className="h2">Memory</h2>
          <p className="muted small">Only what you approve. Search, edit, pin or delete anything EVA remembers.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => { setForm(EMPTY); setDialog({ mode: 'create' }); }} disabled={!prefs?.memoryEnabled}>
          <PlusIcon size={15} /> Add memory
        </button>
      </div>

      {!prefs?.memoryEnabled ? (
        <div className="notice warn">
          <BrainIcon size={18} />
          <div>
            <strong>Memory is turned off.</strong> EVA will not store anything about you. Enable it in{' '}
            <a href="/settings">Settings → Privacy</a> if you want a companion that remembers.
          </div>
        </div>
      ) : paused ? (
        <div className="notice info">
          <BrainIcon size={18} />
          <div>
            <strong>Memory collection is paused.</strong> Existing memories stay available to you, but nothing new is stored.
          </div>
        </div>
      ) : null}

      <div className="grid grid-4">
        <div className="stat">
          <div className="value">{stats.total}</div>
          <div className="key">Total memories</div>
        </div>
        {KINDS.slice(0, 3).map((k) => (
          <div key={k.key} className="stat">
            <div className="value">{stats.byKind[k.key] || 0}</div>
            <div className="key">{k.label}s</div>
          </div>
        ))}
      </div>

      <div className="grid grid-2">
        <div className="panel panel-pad">
          <div className="panel-head">
            <h3>Collection</h3>
          </div>
          <div className="stack-sm">
            <Toggle
              checked={prefs?.memoryEnabled}
              onChange={(v) => setPref({ memoryEnabled: v })}
              label="Allow EVA to keep memories"
              hint="Applies to new conversations. You can still delete anything below."
            />
            <Toggle
              checked={prefs?.memoryPaused}
              onChange={(v) => setPref({ memoryPaused: v })}
              label="Pause collection"
              hint="Temporarily stop saving new memories without deleting existing ones."
              disabled={!prefs?.memoryEnabled}
            />
          </div>
        </div>

        <div className="panel panel-pad">
          <div className="panel-head">
            <h3>Summarise a conversation</h3>
          </div>
          <p className="small muted" style={{ marginBottom: 10 }}>
            EVA reads one conversation and proposes durable memories. You can review them below.
          </p>
          <div className="row">
            <select className="select" value={summaryConversation} onChange={(e) => setSummaryConversation(e.target.value)} style={{ flex: 1 }}>
              <option value="">Choose a conversation…</option>
              {conversations.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <button type="button" className="btn" onClick={summarise} disabled={!summaryConversation || summarising || paused}>
              <SparkIcon size={14} /> {summarising ? 'Reading…' : 'Summarise'}
            </button>
          </div>
        </div>
      </div>

      <div className="panel panel-pad">
        <div className="row" style={{ marginBottom: 14 }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
            <SearchIcon size={16} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--muted)' }} />
            <input className="input" style={{ paddingLeft: 36 }} placeholder="Search memories" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value)} style={{ width: 'auto' }}>
            <option value="">All kinds</option>
            {KINDS.map((k) => (
              <option key={k.key} value={k.key}>{k.label}</option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="stack-sm">
            <div className="skeleton" />
            <div className="skeleton" />
            <div className="skeleton" />
          </div>
        ) : memories.length ? (
          <div className="stack-sm">
            {memories.map((m) => (
              <div key={m.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                <div className="icon-tile"><BrainIcon /></div>
                <div className="grow">
                  <div className="title">
                    {m.pinned ? <PinIcon size={11} style={{ marginRight: 5, color: 'var(--violet-2)' }} /> : null}
                    {m.title}
                  </div>
                  <div className="sub" style={{ whiteSpace: 'normal', marginTop: 2 }}>{m.content}</div>
                  <div className="row" style={{ marginTop: 6 }}>
                    <span className="badge">{m.kind}</span>
                    <span className="tiny muted">importance {m.importance}/5</span>
                    <span className="tiny muted">· {new Date(m.updated_at).toLocaleDateString()}</span>
                  </div>
                </div>
                <div className="row" style={{ gap: 2 }}>
                  <button type="button" className="btn btn-icon btn-ghost" title="Pin" onClick={() => togglePin(m)}><PinIcon size={15} /></button>
                  <button
                    type="button"
                    className="btn btn-icon btn-ghost"
                    title="Edit"
                    onClick={() => {
                      setForm({ kind: m.kind, title: m.title, content: m.content, importance: m.importance, pinned: m.pinned });
                      setDialog({ mode: 'edit', memory: m });
                    }}
                  >
                    <EditIcon size={15} />
                  </button>
                  <button type="button" className="btn btn-icon btn-ghost" title="Delete" onClick={() => setDialog({ mode: 'delete', memory: m })}>
                    <TrashIcon size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">
            <div className="icon"><BrainIcon /></div>
            <h3>{search || kind ? 'No memories match' : 'Nothing remembered yet'}</h3>
            <p className="small">EVA saves memories when you ask her to remember something, or when you summarise a conversation.</p>
          </div>
        )}
      </div>

      {dialog && dialog.mode !== 'delete' ? (
        <Modal
          title={dialog.mode === 'edit' ? 'Edit memory' : 'Add a memory'}
          onClose={() => setDialog(null)}
          footer={
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setDialog(null)}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={save} disabled={!form.title.trim() || !form.content.trim()}>Save memory</button>
            </div>
          }
        >
          <div className="stack">
            <div className="field">
              <label>Kind</label>
              <select className="select" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                {KINDS.map((k) => (
                  <option key={k.key} value={k.key}>{k.label}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Title</label>
              <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Short label" maxLength={140} />
            </div>
            <div className="field">
              <label>What should EVA remember?</label>
              <textarea className="textarea" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder="One or two clear sentences." />
            </div>
            <div className="field">
              <label>Importance · {form.importance}/5</label>
              <input type="range" className="slider" min="1" max="5" value={form.importance} onChange={(e) => setForm({ ...form, importance: Number(e.target.value) })} />
            </div>
            <Toggle checked={form.pinned} onChange={(v) => setForm({ ...form, pinned: v })} label="Pin this memory" hint="Pinned memories are always considered in conversation." />
          </div>
        </Modal>
      ) : null}

      {dialog?.mode === 'delete' ? (
        <Modal
          title="Delete memory?"
          onClose={() => setDialog(null)}
          footer={
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setDialog(null)}>Cancel</button>
              <button type="button" className="btn btn-danger" onClick={remove}>Delete</button>
            </div>
          }
        >
          <p className="small soft">“{dialog.memory.title}” will be permanently removed from EVA’s memory.</p>
        </Modal>
      ) : null}
    </div>
  );
}
