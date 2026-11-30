import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../state/AppContext';
import { AlertIcon, GlobeIcon, SearchIcon, ShieldIcon, SparkIcon } from '../components/Icons';

export default function Research() {
  const { toast } = useApp();
  const [status, setStatus] = useState(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [answer, setAnswer] = useState(null);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState('');
  const [urlQuestion, setUrlQuestion] = useState('');
  const [urlResult, setUrlResult] = useState(null);
  const [urlBusy, setUrlBusy] = useState(false);

  useEffect(() => {
    api.get('/research/status').then(setStatus).catch(() => {});
  }, []);

  const search = async () => {
    if (!query.trim()) return;
    setBusy(true);
    setAnswer(null);
    try {
      const data = await api.post('/research/search', { query });
      setResults(data);
    } catch (err) {
      if (err.code === 'no_search_provider') {
        toast('Add a Brave or Tavily key in Settings → Providers → Research.', 'error');
      } else {
        toast(err.message, 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const answerWithSources = async () => {
    if (!query.trim()) return;
    setBusy(true);
    setAnswer(null);
    try {
      const data = await api.post('/research/answer', { query });
      setAnswer(data);
      if (data.sources?.length) setResults({ query, results: data.sources });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const analyseUrl = async () => {
    if (!url.trim()) return;
    setUrlBusy(true);
    setUrlResult(null);
    try {
      const data = await api.post('/research/analyze', { url, question: urlQuestion || undefined });
      setUrlResult(data);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setUrlBusy(false);
    }
  };

  return (
    <div className="page stack">
      <div>
        <h2 className="h2">Research</h2>
        <p className="muted small">
          Live sources with citations. If no search provider is configured, EVA says so and labels its answer unverified instead of inventing sources.
        </p>
      </div>

      {status && !status.canSearch ? (
        <div className="notice warn">
          <AlertIcon size={18} />
          <div>
            <strong>No live search provider configured.</strong> Add a Brave Search or Tavily API key in{' '}
            <Link to="/settings">Settings → Providers → Research</Link>. You can still analyse a specific URL below, and EVA can answer from her own knowledge — clearly marked unverified.
          </div>
        </div>
      ) : status?.canSearch ? (
        <div className="notice ok">
          <ShieldIcon size={18} /> Live search is connected via {status.searchProviders.join(', ')}. Answers will include sources.
        </div>
      ) : null}

      <div className="panel panel-pad">
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1, minWidth: 220 }}>
            <label>Research question</label>
            <input
              className="input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. What changed in the latest Android privacy rules?"
              onKeyDown={(e) => e.key === 'Enter' && search()}
            />
          </div>
          <button type="button" className="btn" onClick={search} disabled={busy || !query.trim()}>
            <SearchIcon size={15} /> Search
          </button>
          <button type="button" className="btn btn-primary" onClick={answerWithSources} disabled={busy || !query.trim()}>
            <SparkIcon size={15} /> {busy ? 'Researching…' : 'Answer with sources'}
          </button>
        </div>
      </div>

      {answer ? (
        <div className="panel panel-pad">
          <div className="panel-head">
            <h3>EVA’s answer</h3>
            <div className="spacer" />
            <span className={`pill ${answer.verified ? 'ok' : 'warn'}`}>
              <span className="dot" /> {answer.verified ? `${answer.sources.length} sources` : 'Unverified — no live sources'}
            </span>
          </div>
          {answer.model ? <div className="tiny muted" style={{ marginBottom: 8 }}>{answer.model}</div> : null}
          <div className="small" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.7 }}>{answer.answer}</div>
          {answer.searchError ? <div className="notice warn" style={{ marginTop: 12 }}>Search failed: {answer.searchError}</div> : null}
          {answer.sources?.length ? (
            <div style={{ marginTop: 14 }}>
              <div className="label" style={{ marginBottom: 6 }}>Sources</div>
              <div className="stack-sm">
                {answer.sources.map((s, idx) => (
                  <a key={s.url} href={s.url} target="_blank" rel="noreferrer noopener" className="list-item">
                    <div className="icon-tile" style={{ width: 30, height: 30, fontSize: 12 }}>[{idx + 1}]</div>
                    <div className="grow">
                      <div className="title" style={{ color: 'var(--ink)' }}>{s.title || s.url}</div>
                      <div className="sub">{s.url}</div>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {results?.results?.length ? (
        <div className="panel panel-pad">
          <div className="panel-head">
            <h3>Search results</h3>
            <div className="spacer" />
            <span className="badge">{results.results.length}</span>
          </div>
          <div className="stack-sm">
            {results.results.map((r, idx) => (
              <a key={r.url} href={r.url} target="_blank" rel="noreferrer noopener" className="list-item">
                <div className="icon-tile" style={{ width: 30, height: 30, fontSize: 12 }}>[{idx + 1}]</div>
                <div className="grow">
                  <div className="title" style={{ color: 'var(--ink)' }}>{r.title}</div>
                  <div className="sub" style={{ whiteSpace: 'normal' }}>{r.snippet}</div>
                  <div className="tiny muted" style={{ marginTop: 2 }}>{r.url}</div>
                </div>
              </a>
            ))}
          </div>
        </div>
      ) : null}

      <div className="panel panel-pad">
        <div className="panel-head">
          <h3>Analyse a specific page</h3>
        </div>
        <p className="small muted" style={{ marginBottom: 10 }}>
          EVA fetches the page, reads it, and answers strictly from its content. Private network addresses are blocked.
        </p>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: 1, minWidth: 220 }}>
            <label>URL</label>
            <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/article" />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 220 }}>
            <label>Question (optional)</label>
            <input className="input" value={urlQuestion} onChange={(e) => setUrlQuestion(e.target.value)} placeholder="Summarise the key points" />
          </div>
          <button type="button" className="btn" onClick={analyseUrl} disabled={urlBusy || !url.trim()}>
            <GlobeIcon size={15} /> {urlBusy ? 'Reading…' : 'Analyse'}
          </button>
        </div>
        {urlResult ? (
          <div className="notice info" style={{ marginTop: 14, flexDirection: 'column' }}>
            <strong>{urlResult.title || urlResult.url}</strong>
            <div className="small" style={{ marginTop: 6, whiteSpace: 'pre-wrap', color: 'var(--ink-soft)' }}>{urlResult.answer}</div>
            <a href={urlResult.url} target="_blank" rel="noreferrer noopener" className="tiny" style={{ marginTop: 6 }}>{urlResult.url}</a>
          </div>
        ) : null}
      </div>
    </div>
  );
}
