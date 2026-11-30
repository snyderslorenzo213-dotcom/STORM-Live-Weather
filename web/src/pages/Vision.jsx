import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useApp } from '../state/AppContext';
import { AlertIcon, DownloadIcon, ImageIcon, SearchIcon, SparkIcon, TrashIcon, UploadIcon } from '../components/Icons';

function size(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
}

export default function Vision() {
  const { toast, status } = useApp();
  const [files, setFiles] = useState([]);
  const [selected, setSelected] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [text, setText] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [genPrompt, setGenPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState(null);
  const fileRef = useRef(null);

  const load = async () => {
    try {
      const data = await api.get('/files');
      setFiles(data.files);
      setSelected((prev) => (prev ? data.files.find((f) => f.id === prev.id) || null : data.files[0] || null));
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const pick = (file) => {
    setSelected(file);
    setAnalysis(file.analysis || null);
    setAnswer(null);
    setText(null);
    setQuestion('');
    setPrompt('');
  };

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const data = await api.upload('/files', file);
      toast(`${data.file.name} uploaded.`, 'ok');
      await load();
      pick(data.file);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const analyse = async () => {
    if (!selected) return;
    setBusy(true);
    setAnswer(null);
    try {
      const data = await api.post(`/files/${selected.id}/analyse`, { prompt: prompt || undefined });
      setAnalysis(data.analysis);
      await load();
      toast('Analysis ready.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const ask = async () => {
    if (!selected || !question.trim()) return;
    setBusy(true);
    try {
      const data = await api.post(`/files/${selected.id}/ask`, { question });
      setAnswer(data.answer);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const showText = async () => {
    try {
      const data = await api.get(`/files/${selected.id}/text`);
      setText(data.text || '(no text extracted)');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const generate = async () => {
    if (!genPrompt.trim()) return;
    setGenerating(true);
    setGenerated(null);
    try {
      const data = await api.post('/files/generate', { prompt: genPrompt });
      setGenerated(data.file);
      await load();
      toast('Image generated.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const remove = async () => {
    if (!selected) return;
    try {
      await api.del(`/files/${selected.id}`);
      setSelected(null);
      await load();
      toast('File deleted.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="page stack">
      <div className="spread">
        <div>
          <h2 className="h2">Vision & files</h2>
          <p className="muted small">Images, screenshots, PDFs and text files. Text extraction works offline; image analysis needs a vision-capable model.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => fileRef.current?.click()} disabled={uploading}>
          <UploadIcon size={15} /> {uploading ? 'Uploading…' : 'Upload file'}
        </button>
        <input ref={fileRef} type="file" hidden onChange={upload} accept="image/*,.pdf,.txt,.md,.csv,.json,.log,.yml,.yaml,.xml,.html" />
      </div>

      {!status?.ready ? (
        <div className="notice warn">
          <AlertIcon size={18} /> Add an AI provider to analyse images and summarise documents. Uploading, storing and text extraction already work.
        </div>
      ) : null}

      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>Generate an image</h3>
          <div className="spacer" />
          <span className="pill plain">Provider image endpoint</span>
        </div>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1, minWidth: 220 }}>
            <label>Describe the image</label>
            <input
              className="input"
              value={genPrompt}
              onChange={(e) => setGenPrompt(e.target.value)}
              placeholder="e.g. A calm violet-lit study at night, cinematic"
              onKeyDown={(e) => e.key === 'Enter' && generate()}
            />
          </div>
          <button type="button" className="btn btn-primary" onClick={generate} disabled={generating || !genPrompt.trim()}>
            <SparkIcon size={15} /> {generating ? 'Generating…' : 'Generate'}
          </button>
        </div>
        {generated ? (
          <div style={{ marginTop: 14 }}>
            <img
              src={`/api/files/${generated.id}/download`}
              alt={generated.analysis?.prompt || 'Generated image'}
              style={{ width: '100%', maxWidth: 420, borderRadius: 14, border: '1px solid var(--line-strong)', display: 'block' }}
            />
            <button type="button" className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => pick(generated)}>
              Open in file viewer
            </button>
          </div>
        ) : null}
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(240px, 320px) minmax(0, 1fr)', gap: 16 }}>
        <div className="panel panel-pad" style={{ alignSelf: 'start' }}>
          <div className="panel-head">
            <h3>Your files</h3>
            <div className="spacer" />
            <span className="badge">{files.length}</span>
          </div>
          {files.length ? (
            <div className="stack-sm" style={{ maxHeight: 560, overflowY: 'auto' }}>
              {files.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className="list-item"
                  style={{ textAlign: 'left', cursor: 'pointer', borderColor: selected?.id === f.id ? 'rgba(139,92,246,.5)' : undefined }}
                  onClick={() => pick(f)}
                >
                  <div className="icon-tile">{f.kind === 'image' ? <ImageIcon /> : <SparkIcon />}</div>
                  <div className="grow">
                    <div className="title">{f.name}</div>
                    <div className="sub">{f.kind} · {size(Number(f.size))} · {f.has_text ? 'text ready' : 'no text'}</div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="empty">
              <div className="icon"><ImageIcon /></div>
              <h3>No files yet</h3>
              <p className="small">Upload a photo, screenshot, PDF or text file.</p>
            </div>
          )}
        </div>

        <div className="panel panel-pad">
          {selected ? (
            <div className="stack">
              <div className="spread">
                <div>
                  <h3 className="h3">{selected.name}</h3>
                  <div className="tiny muted">{selected.mime} · {size(Number(selected.size))} · uploaded {new Date(selected.created_at).toLocaleString()}</div>
                </div>
                <div className="row">
                  <a className="btn btn-icon btn-ghost" href={`/api/files/${selected.id}/download`} title="Download"><DownloadIcon /></a>
                  <button type="button" className="btn btn-icon btn-ghost" onClick={remove} title="Delete"><TrashIcon /></button>
                </div>
              </div>

              {selected.kind === 'image' ? (
                <div style={{ borderRadius: 14, overflow: 'hidden', border: '1px solid var(--line)', background: '#000' }}>
                  <img src={`/api/files/${selected.id}/download`} alt={selected.name} style={{ display: 'block', width: '100%', maxHeight: 380, objectFit: 'contain' }} />
                </div>
              ) : null}

              <div className="row">
                <button type="button" className="btn btn-primary" onClick={analyse} disabled={busy}>
                  <SparkIcon size={14} /> {busy ? 'Working…' : selected.kind === 'image' ? 'Analyse image' : 'Summarise document'}
                </button>
                {selected.has_text ? (
                  <button type="button" className="btn" onClick={showText}>Show extracted text</button>
                ) : null}
              </div>

              {selected.kind === 'image' ? (
                <div className="field">
                  <label>Optional instruction</label>
                  <input className="input" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. Read the text in this screenshot and explain it" />
                </div>
              ) : null}

              {analysis?.text ? (
                <div className="notice info" style={{ whiteSpace: 'pre-wrap', flexDirection: 'column' }}>
                  <strong>{analysis.kind === 'image' ? 'Image analysis' : 'Document summary'}{analysis.model ? ` · ${analysis.model}` : ''}</strong>
                  <div className="small" style={{ marginTop: 6, color: 'var(--ink-soft)' }}>{analysis.text}</div>
                </div>
              ) : null}

              {selected.has_text ? (
                <div className="field">
                  <label>Ask a question about this document</label>
                  <div className="row">
                    <input
                      className="input"
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="What does this document say about…"
                      onKeyDown={(e) => e.key === 'Enter' && ask()}
                    />
                    <button type="button" className="btn" onClick={ask} disabled={busy || !question.trim()}>
                      <SearchIcon size={14} /> Ask
                    </button>
                  </div>
                </div>
              ) : null}

              {answer ? (
                <div className="notice ok" style={{ whiteSpace: 'pre-wrap' }}>
                  <div>
                    <strong>Answer</strong>
                    <div className="small" style={{ marginTop: 6, color: 'var(--ink-soft)' }}>{answer}</div>
                  </div>
                </div>
              ) : null}

              {text ? (
                <div>
                  <div className="row" style={{ marginBottom: 6 }}>
                    <span className="label">Extracted text</span>
                    <div style={{ flex: 1 }} />
                    <button type="button" className="btn btn-sm" onClick={() => setText(null)}>Hide</button>
                  </div>
                  <pre className="mono" style={{ maxHeight: 320, overflow: 'auto', background: 'rgba(0,0,0,.4)', padding: 12, borderRadius: 10, border: '1px solid var(--line)', whiteSpace: 'pre-wrap' }}>
                    {text}
                  </pre>
                </div>
              ) : null}

              {!selected.has_text && selected.kind !== 'image' ? (
                <div className="notice">
                  <AlertIcon size={16} /> No text could be extracted. Supported: text, Markdown, CSV, JSON and text-based PDFs. Scanned PDFs can be uploaded as images for vision analysis.
                </div>
              ) : null}
            </div>
          ) : (
            <div className="empty" style={{ padding: '60px 20px' }}>
              <div className="icon"><ImageIcon /></div>
              <h3>Select a file</h3>
              <p className="small">Choose a file on the left, or upload a new one to analyse it with EVA.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
