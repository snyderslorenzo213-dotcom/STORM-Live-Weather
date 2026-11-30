import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Avatar from '../components/Avatar';
import Markdown from '../components/Markdown';
import { useApp } from '../state/AppContext';
import { useVoice } from '../hooks/useVoice';
import { api } from '../api';
import {
  AlertIcon,
  BrainIcon,
  ChatIcon,
  MicIcon,
  PaperclipIcon,
  PlusIcon,
  SendIcon,
  StopIcon,
  VolumeIcon,
  VolumeXIcon,
  WaveIcon,
  XIcon,
} from '../components/Icons';

const MODES = [
  { key: 'standard', label: 'Standard' },
  { key: 'professional', label: 'Professional' },
  { key: 'companion', label: 'Companion' },
  { key: 'creative', label: 'Creative' },
  { key: 'adult', label: 'Adult · private' },
];

const SUGGESTIONS = [
  'Help me plan my week around my priorities',
  'Explain something complicated in simple terms',
  'Draft a message I can send to a client',
  'Research a topic and cite your sources',
];

export default function Eva() {
  const { prefs, status, updatePrefs, toast, refreshStatus } = useApp();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const conversationId = params.get('c');

  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(!!conversationId);
  const [input, setInput] = useState('');
  const [interim, setInterim] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [mode, setMode] = useState(prefs?.personalityMode || 'companion');
  const [research, setResearch] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState(null);
  const [route, setRoute] = useState(null);

  const abortRef = useRef(null);
  const scrollRef = useRef(null);
  const fileRef = useRef(null);
  const inputRef = useRef(null);
  const knownIdRef = useRef(null);
  const newIdRef = useRef(null);
  const listenHandledRef = useRef(false);

  const voice = useVoice({
    settings: prefs?.voice,
    onFinal: (text) => setInput((prev) => (prev ? `${prev.trimEnd()} ${text}` : text)),
    onInterim: (text) => setInterim(text),
  });

  useEffect(() => {
    if (!conversationId) {
      knownIdRef.current = null;
      setMessages([]);
      setLoading(false);
      return undefined;
    }
    if (knownIdRef.current === conversationId) return undefined;
    let cancelled = false;
    setLoading(true);
    api
      .get(`/conversations/${conversationId}`)
      .then((data) => {
        if (cancelled) return;
        knownIdRef.current = conversationId;
        setMessages(
          data.messages.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            attachments: m.attachments || [],
            tools: m.tool_trace || [],
            model: m.model,
          })),
        );
        setMode(data.conversation.mode || 'companion');
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError({ message: err.message, code: err.code });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, interim]);

  useEffect(() => {
    if (listenHandledRef.current) return;
    if (params.get('listen') === '1') {
      listenHandledRef.current = true;
      voice.startListening();
      setParams({}, { replace: true });
    }
  }, [params, setParams, voice]);

  const avatarState = voice.listening ? 'listening' : streaming ? 'thinking' : voice.speaking ? 'speaking' : 'idle';
  const speakingLevel = voice.speaking ? 0.75 : voice.listening ? voice.micLevel : 0;

  const applyToLast = (fn) => setMessages((prev) => prev.map((m, i) => (i === prev.length - 1 ? fn(m) : m)));

  const send = async () => {
    const text = input.trim();
    if ((!text && !attachments.length) || streaming) return;
    setError(null);
    setInterim('');

    const assistantId = `stream-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: `local-${Date.now()}`, role: 'user', content: text, attachments: [...attachments], tools: [] },
      { id: assistantId, role: 'assistant', content: '', tools: [], streaming: true },
    ]);
    const sentAttachments = attachments;
    setInput('');
    setAttachments([]);
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;
    newIdRef.current = conversationId;
    let finalText = '';

    try {
      await api.stream(
        '/chat/stream',
        {
          conversationId: conversationId || undefined,
          message: text,
          mode,
          attachmentIds: sentAttachments.map((a) => a.id),
          research,
        },
        {
          signal: controller.signal,
          onEvent: (event, data) => {
            if (event === 'meta') {
              newIdRef.current = data.conversationId;
            } else if (event === 'route') {
              setRoute(data);
            } else if (event === 'delta') {
              finalText += data.text;
              applyToLast((m) => (m.id === assistantId ? { ...m, content: m.content + data.text } : m));
            } else if (event === 'tool') {
              applyToLast((m) => {
                if (m.id !== assistantId) return m;
                const tools = [...m.tools];
                const existing = tools.findIndex((t) => t.name === data.name && t.status === 'running');
                if (data.status === 'running') tools.push({ ...data });
                else if (existing >= 0) tools[existing] = { ...tools[existing], ...data };
                else tools.push({ ...data });
                return { ...m, tools };
              });
            } else if (event === 'done') {
              newIdRef.current = data.conversationId;
              applyToLast((m) =>
                m.id === assistantId ? { ...m, id: data.messageId, streaming: false, model: data.model } : m,
              );
            } else if (event === 'error') {
              setError({ message: data.message, code: data.code, detail: data.detail });
              setMessages((prev) =>
                prev
                  .map((m) => (m.id === assistantId ? { ...m, streaming: false } : m))
                  .filter((m) => !(m.id === assistantId && !m.content && !m.tools?.length)),
              );
            }
          },
        },
      );

      if (finalText && !prefs?.voice?.muted) {
        if (prefs?.voice?.engine === 'piper') {
          voice.speakServer(finalText).catch(() => voice.speak(finalText));
        } else {
          voice.speak(finalText);
        }
      }
      refreshStatus();
    } catch (err) {
      if (err.name !== 'AbortError') {
        setError({ message: err.message, code: err.code, detail: err.extra?.detail });
      }
      setMessages((prev) =>
        prev
          .map((m) => (m.id === assistantId ? { ...m, streaming: false } : m))
          .filter((m) => !(m.id === assistantId && !m.content && !m.tools?.length)),
      );
    } finally {
      setStreaming(false);
      abortRef.current = null;
      if (newIdRef.current && newIdRef.current !== conversationId) {
        knownIdRef.current = newIdRef.current;
        navigate(`/eva?c=${newIdRef.current}`, { replace: true });
      }
    }
  };

  const stop = () => {
    abortRef.current?.abort();
    setStreaming(false);
    voice.cancel();
  };

  const onFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const data = await api.upload('/files', file);
      setAttachments((prev) => [...prev, data.file]);
      toast(`${data.file.name} attached.`, 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const saveMemory = async () => {
    if (!conversationId) return;
    try {
      const data = await api.post('/memories/summarise', { conversationId });
      toast(data.count ? `Saved ${data.count} memories from this conversation.` : 'Nothing new worth remembering in this conversation.', data.count ? 'ok' : 'info');
      refreshStatus();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const toggleMute = async () => {
    if (!prefs?.voice?.muted) voice.cancel();
    try {
      await updatePrefs({ voice: { muted: !prefs?.voice?.muted } });
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const toggleHandsFree = async () => {
    const next = !prefs?.voice?.handsFree;
    try {
      await updatePrefs({ voice: { handsFree: next } });
      if (next) voice.startListening();
      else voice.stopListening();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="chat-page">
      <div className="chat-head">
        <div className="mini-avatar">
          <Avatar state={avatarState} size={44} appearance={prefs?.avatar} speakingLevel={speakingLevel} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8 }}>
            <strong style={{ fontSize: 14.5 }}>{prefs?.evaName || 'EVA'}</strong>
            <span className={`pill ${status?.ready ? 'ok' : 'warn'}`} style={{ fontSize: 10 }}>
              <span className="dot" />
              {voice.listening ? 'Listening' : streaming ? 'Thinking' : voice.speaking ? 'Speaking' : status?.ready ? 'Ready' : 'No provider'}
            </span>
          </div>
          <div className="tiny muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {route ? `${route.model} · ${route.provider?.label}` : status?.chatRoute ? `${status.chatRoute.model} · ${status.chatRoute.provider}` : 'Configure a provider to chat'}
          </div>
        </div>
        <div style={{ flex: 1 }} />
        <select
          className="select"
          value={mode}
          onChange={(e) => {
            if (e.target.value === 'adult' && !prefs?.adultEnabled) {
              toast('Enable adult mode in Settings → Personality first.', 'error');
              return;
            }
            setMode(e.target.value);
          }}
          style={{ width: 'auto', fontSize: 12.5, padding: '7px 30px 7px 10px' }}
          aria-label="Conversation mode"
        >
          {MODES.map((m) => (
            <option key={m.key} value={m.key} disabled={m.key === 'adult' && !prefs?.adultEnabled}>
              {m.label}
            </option>
          ))}
        </select>
        <Link to="/eva" className="btn btn-icon btn-ghost" title="New conversation" onClick={() => { knownIdRef.current = null; setMessages([]); }}>
          <PlusIcon />
        </Link>
      </div>

      <div className="chat-scroll" ref={scrollRef}>
        {loading ? (
          <div className="stack" style={{ padding: 20 }}>
            <div className="skeleton" style={{ width: '55%' }} />
            <div className="skeleton" style={{ width: '75%' }} />
            <div className="skeleton" style={{ width: '40%' }} />
          </div>
        ) : null}

        {!loading && !messages.length ? (
          <div className="empty" style={{ paddingTop: 40 }}>
            <Avatar state={voice.listening ? 'listening' : 'idle'} size={170} appearance={prefs?.avatar} speakingLevel={0} />
            <h3 style={{ marginTop: 8 }}>Say something, {prefs?.evaName || 'EVA'} is listening</h3>
            <p className="small muted" style={{ maxWidth: 420 }}>
              Text or talk. Attach a file, switch the conversation mode, or turn on research for cited answers.
            </p>
            <div className="row" style={{ justifyContent: 'center', marginTop: 10 }}>
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" className="btn btn-sm" onClick={() => { setInput(s); inputRef.current?.focus(); }}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.role === 'user' ? 'user' : 'assistant'}`}>
            <div className="msg-avatar">{m.role === 'user' ? 'YOU' : 'E'}</div>
            <div style={{ minWidth: 0 }}>
              <div className="bubble">
                {m.role === 'assistant' ? (
                  m.content ? (
                    <Markdown text={m.content} />
                  ) : m.streaming ? (
                    <span className="typing">
                      <span />
                      <span />
                      <span />
                    </span>
                  ) : (
                    <span className="muted small">No response was produced.</span>
                  )
                ) : (
                  m.content
                )}

                {m.attachments?.length ? (
                  <div style={{ marginTop: 8 }} className="row">
                    {m.attachments.map((a) => (
                      <span key={a.id || a.name} className="attach-chip">
                        <PaperclipIcon size={11} /> {a.name}
                      </span>
                    ))}
                  </div>
                ) : null}

                {m.tools?.length ? (
                  <div style={{ marginTop: 8 }}>
                    {m.tools.map((t, idx) => (
                      <span key={`${t.name}-${idx}`} className={`tool-chip ${t.status === 'error' ? 'error' : ''}`}>
                        {t.status === 'running' ? '◌' : t.status === 'error' ? '!' : '✓'} {t.label || t.name}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
              {m.role === 'assistant' && m.model ? (
                <div className="msg-meta">
                  <span>{m.model}</span>
                  {m.streaming ? <span>· streaming</span> : null}
                </div>
              ) : null}
            </div>
          </div>
        ))}

        {interim ? (
          <div className="msg user">
            <div className="msg-avatar">YOU</div>
            <div className="bubble" style={{ opacity: 0.7, fontStyle: 'italic' }}>
              {interim}
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="notice bad">
            <AlertIcon size={18} />
            <div>
              <strong>{error.code === 'no_provider' ? 'EVA has no provider configured.' : error.code === 'provider_auth' ? 'Provider credentials were rejected.' : 'Something went wrong.'}</strong>
              <div className="small" style={{ marginTop: 3 }}>{error.message}</div>
              {error.detail ? <div className="tiny mono" style={{ marginTop: 6, opacity: 0.7 }}>{String(error.detail).slice(0, 240)}</div> : null}
              {['no_provider', 'no_model', 'provider_auth'].includes(error.code) ? (
                <Link to="/settings" className="btn btn-sm" style={{ marginTop: 8 }}>Open provider settings</Link>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      <div className="composer-wrap">
        {attachments.length ? (
          <div className="row" style={{ marginBottom: 8 }}>
            {attachments.map((a) => (
              <span key={a.id} className="attach-chip">
                <PaperclipIcon size={11} /> {a.name}
                <button type="button" onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== a.id))} aria-label="Remove attachment">
                  <XIcon size={11} />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <div className="composer">
          <button type="button" className="btn btn-icon btn-ghost" onClick={() => fileRef.current?.click()} title="Attach a file" aria-label="Attach a file">
            <PaperclipIcon />
          </button>
          <input ref={fileRef} type="file" hidden onChange={onFile} accept="image/*,.pdf,.txt,.md,.csv,.json,.log,.yml,.yaml,.xml,.html" />
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            placeholder={voice.listening ? 'Listening…' : 'Message EVA…'}
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(150, e.target.scrollHeight)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            aria-label="Message"
          />
          <div className="composer-actions">
            <button
              type="button"
              className={`mic-btn ${voice.listening ? 'live' : voice.speaking ? 'speaking' : ''}`}
              onClick={voice.toggleListening}
              title={voice.listening ? 'Stop listening' : 'Speak to EVA'}
              aria-label="Microphone"
            >
              <MicIcon />
            </button>
            {streaming ? (
              <button type="button" className="btn btn-icon btn-danger" onClick={stop} title="Stop" aria-label="Stop">
                <StopIcon />
              </button>
            ) : (
              <button type="button" className="btn btn-icon btn-primary" onClick={send} disabled={!input.trim() && !attachments.length} title="Send" aria-label="Send">
                <SendIcon />
              </button>
            )}
          </div>
        </div>

        <div className="composer-bar">
          <button type="button" className={`btn btn-sm ${research ? 'btn-primary' : ''}`} onClick={() => setResearch((v) => !v)} title="Ground answers in live web sources">
            <ChatIcon size={13} /> Research
          </button>
          <button type="button" className={`btn btn-sm ${prefs?.voice?.handsFree ? 'btn-primary' : ''}`} onClick={toggleHandsFree}>
            <WaveIcon size={13} /> Hands-free
          </button>
          <button type="button" className="btn btn-sm" onClick={toggleMute} title="Mute spoken replies">
            {prefs?.voice?.muted ? <VolumeXIcon size={13} /> : <VolumeIcon size={13} />}
            {prefs?.voice?.muted ? 'Muted' : 'Speak'}
          </button>
          {conversationId ? (
            <button type="button" className="btn btn-sm" onClick={saveMemory} title="Summarise this conversation into memories" disabled={streaming}>
              <BrainIcon size={13} /> Save to memory
            </button>
          ) : null}
          {voice.listening ? (
            <span className="row" style={{ gap: 6, minWidth: 90 }}>
              <span className="meter" style={{ width: 64 }}>
                <span style={{ width: `${Math.round(voice.micLevel * 100)}%` }} />
              </span>
              <span className="tiny muted">mic</span>
            </span>
          ) : null}
          <span style={{ flex: 1 }} />
          <span className="tiny muted">{prefs?.voice?.muted ? 'Spoken replies off' : `${prefs?.voice?.accent || 'British'} voice · ${Number(prefs?.voice?.rate || 1).toFixed(1)}×`}</span>
        </div>
        {voice.error ? <div className="tiny" style={{ color: 'var(--warn)', marginTop: 6 }}>{voice.error}</div> : null}
      </div>
    </div>
  );
}
