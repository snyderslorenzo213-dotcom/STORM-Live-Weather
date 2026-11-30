import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../state/AppContext';
import { Modal } from '../components/UI';
import { ArchiveIcon, ChatIcon, DownloadIcon, EditIcon, PinIcon, PlusIcon, SearchIcon, TrashIcon } from '../components/Icons';

function when(iso) {
  const date = new Date(iso);
  const diff = Date.now() - date.getTime();
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
  if (diff < 7 * 86_400_000) return `${Math.round(diff / 86_400_000)}d ago`;
  return date.toLocaleDateString();
}

export default function Conversations() {
  const { toast, refreshStatus } = useApp();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState(null);
  const [title, setTitle] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get(`/conversations?search=${encodeURIComponent(search)}&archived=${archived ? '1' : '0'}`);
      setItems(data.conversations);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [search, archived, toast]);

  useEffect(() => {
    const timer = setTimeout(load, 220);
    return () => clearTimeout(timer);
  }, [load]);

  const patch = async (conv, body) => {
    try {
      await api.patch(`/conversations/${conv.id}`, body);
      await load();
      refreshStatus();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const remove = async () => {
    try {
      await api.del(`/conversations/${dialog.conv.id}`);
      setDialog(null);
      await load();
      refreshStatus();
      toast('Conversation deleted.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const create = async () => {
    try {
      const data = await api.post('/conversations', {});
      navigate(`/eva?c=${data.conversation.id}`);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="page stack">
      <div className="spread">
        <div>
          <h2 className="h2">Conversations</h2>
          <p className="muted small">Every thread is private to your account. Export or delete at any time.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={create}>
          <PlusIcon size={15} /> New conversation
        </button>
      </div>

      <div className="panel panel-pad">
        <div className="row" style={{ marginBottom: 14 }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
            <SearchIcon size={16} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 36 }}
              placeholder="Search conversations"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button type="button" className={`btn ${archived ? 'btn-primary' : ''}`} onClick={() => setArchived((v) => !v)}>
            <ArchiveIcon size={14} /> {archived ? 'Archived' : 'Active'}
          </button>
        </div>

        {loading ? (
          <div className="stack-sm">
            <div className="skeleton" />
            <div className="skeleton" />
            <div className="skeleton" />
          </div>
        ) : items.length ? (
          <div className="stack-sm">
            {items.map((c) => (
              <div key={c.id} className="list-item">
                <div className="icon-tile">
                  <ChatIcon />
                </div>
                <Link to={`/eva?c=${c.id}`} className="grow" style={{ color: 'inherit' }}>
                  <div className="title">
                    {c.pinned ? <PinIcon size={11} style={{ marginRight: 5, color: 'var(--violet-2)' }} /> : null}
                    {c.title}
                  </div>
                  <div className="sub">
                    {c.message_count} messages · {c.mode} · {when(c.updated_at)}
                  </div>
                </Link>
                <div className="row" style={{ gap: 2 }}>
                  <button type="button" className="btn btn-icon btn-ghost" title={c.pinned ? 'Unpin' : 'Pin'} onClick={() => patch(c, { pinned: !c.pinned })}>
                    <PinIcon size={15} />
                  </button>
                  <button type="button" className="btn btn-icon btn-ghost" title="Rename" onClick={() => { setTitle(c.title); setDialog({ mode: 'rename', conv: c }); }}>
                    <EditIcon size={15} />
                  </button>
                  <button type="button" className="btn btn-icon btn-ghost" title="Archive" onClick={() => patch(c, { archived: !c.archived })}>
                    <ArchiveIcon size={15} />
                  </button>
                  <a className="btn btn-icon btn-ghost" title="Export" href={`/api/conversations/${c.id}/export`} onClick={(e) => e.stopPropagation()}>
                    <DownloadIcon size={15} />
                  </a>
                  <button type="button" className="btn btn-icon btn-ghost" title="Delete" onClick={() => setDialog({ mode: 'delete', conv: c })}>
                    <TrashIcon size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">
            <div className="icon"><ChatIcon /></div>
            <h3>{archived ? 'No archived conversations' : 'No conversations yet'}</h3>
            <p className="small">Start one from EVA and it will appear here.</p>
            <Link to="/eva" className="btn btn-primary btn-sm">Open EVA</Link>
          </div>
        )}
      </div>

      {dialog?.mode === 'rename' ? (
        <Modal
          title="Rename conversation"
          onClose={() => setDialog(null)}
          footer={
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setDialog(null)}>Cancel</button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  await patch(dialog.conv, { title });
                  setDialog(null);
                }}
              >
                Save
              </button>
            </div>
          }
        >
          <div className="field">
            <label>Title</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} autoFocus />
          </div>
        </Modal>
      ) : null}

      {dialog?.mode === 'delete' ? (
        <Modal
          title="Delete conversation?"
          onClose={() => setDialog(null)}
          footer={
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setDialog(null)}>Cancel</button>
              <button type="button" className="btn btn-danger" onClick={remove}>Delete permanently</button>
            </div>
          }
        >
          <p className="small soft">
            “{dialog.conv.title}” and its {dialog.conv.message_count} messages will be removed. This cannot be undone.
          </p>
        </Modal>
      ) : null}
    </div>
  );
}
