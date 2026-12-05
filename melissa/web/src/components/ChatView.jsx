import { useEffect, useRef, useState } from 'react';
import Avatar from './Avatar.jsx';
import { Icon } from './Icons.jsx';
import { timeOf } from '../lib/format.js';
import { speechRecognitionSupported } from '../lib/voice.js';

function inline(text) {
  return String(text)
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part, index) =>
      part.startsWith('**') && part.endsWith('**') ? (
        <strong key={index}>{part.slice(2, -2)}</strong>
      ) : (
        <span key={index}>{part}</span>
      )
    );
}

export function RichText({ text }) {
  const blocks = String(text || '').split(/\n{2,}/);
  return (
    <div className="rich">
      {blocks.map((block, blockIndex) => {
        const lines = block.split('\n').filter((line) => line.trim().length);
        if (!lines.length) return null;

        let heading = null;
        let body = lines;
        const headingMatch = lines[0].match(/^#{1,6}\s+(.*)$/);
        if (headingMatch) {
          heading = headingMatch[1];
          body = lines.slice(1);
        }

        const isList = body.length > 0 && body.every((line) => /^\s*[-•*]\s+/.test(line));
        return (
          <div className="rich-block" key={blockIndex}>
            {heading ? <h4>{heading}</h4> : null}
            {isList ? (
              <ul>
                {body.map((line, index) => (
                  <li key={index}>{inline(line.replace(/^\s*[-•*]\s+/, ''))}</li>
                ))}
              </ul>
            ) : body.length ? (
              <p>
                {body.map((line, index) => (
                  <span key={index}>
                    {inline(line)}
                    {index < body.length - 1 ? <br /> : null}
                  </span>
                ))}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function Message({ message, speakingId, onSpeak, onStopSpeak }) {
  const isUser = message.role === 'user';
  const isSpeaking = speakingId === message.id;
  return (
    <div className={`msg ${isUser ? 'msg--user' : 'msg--melissa'}`}>
      {!isUser ? <Avatar size={30} /> : null}
      <div className="msg__body">
        <div className="msg__bubble">
          <RichText text={message.content} />
        </div>
        <div className="msg__meta">
          <span>{timeOf(message.created_at)}</span>
          {!isUser ? (
            <button
              type="button"
              className="msg__speak"
              onClick={() => (isSpeaking ? onStopSpeak() : onSpeak(message))}
              aria-label={isSpeaking ? 'Stop reading' : 'Read this aloud'}
            >
              <Icon name={isSpeaking ? 'stop' : 'volume'} size={13} />
            </button>
          ) : null}
          {message.reminderLabel ? (
            <span className="msg__chip">
              <Icon name="bell" size={12} /> {message.reminderLabel}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const PROMPTS = [
  'Plan my day',
  'Remind me to call Mom tomorrow at 6pm',
  'I need to think something through',
  'Praat bietjie Afrikaans met my',
];

export default function ChatView({
  settings,
  greeting,
  messages,
  streamText,
  sending,
  error,
  aiReady,
  listening,
  interim,
  speaking,
  speakingId,
  onSend,
  onRetry,
  onStop,
  onMic,
  onStopSpeak,
  onSpeak,
  onNewChat,
  onOpenConversations,
  onToggleAutoSpeak,
}) {
  const [draft, setDraft] = useState('');
  const listRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    const node = listRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, streamText, sending]);

  useEffect(() => {
    if (interim) setDraft(interim);
  }, [interim]);

  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight, 132)}px`;
  }, [draft]);

  const submit = (event) => {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setDraft('');
    onSend(text);
  };

  const status = !aiReady
    ? 'Waking up…'
    : listening
      ? 'Listening…'
      : sending
        ? 'Thinking…'
        : speaking
          ? 'Speaking…'
          : 'Here with you';

  const avatarState = !aiReady
    ? 'thinking'
    : listening
      ? 'listening'
      : sending
        ? 'thinking'
        : speaking
          ? 'speaking'
          : 'idle';

  const isEmpty = !messages.length && !streamText && !sending;

  return (
    <section className="chat">
      <header className="chat-head">
        <button type="button" className="chat-head__id" onClick={onOpenConversations}>
          <Avatar size={44} state={avatarState} />
          <span className="chat-head__text">
            <strong>Melissa</strong>
            <em className={listening || speaking ? 'is-live' : ''}>{status}</em>
          </span>
        </button>
        <div className="chat-head__actions">
          <button type="button" className="icon-btn" onClick={onNewChat} aria-label="New conversation">
            <Icon name="plus" size={19} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenConversations}
            aria-label="Conversations"
          >
            <Icon name="list" size={19} />
          </button>
        </div>
      </header>

      <div className="messages" ref={listRef}>
        {isEmpty ? (
          <div className="welcome">
            <Avatar size={116} state={aiReady ? 'idle' : 'thinking'} />
            <h2>{greeting || "Hi, I'm Melissa."}</h2>
            <p className="welcome__lede">
              {settings.ownerName
                ? `Tell me what's on your mind, ${settings.ownerName}. I'll remember what matters.`
                : "Tell me what's on your mind. I'll remember what matters."}
            </p>
            {!aiReady ? (
              <p className="welcome__waking">
                <span className="dot-pulse" /> My local AI engine is waking up — first start can
                take a minute.
              </p>
            ) : null}
            <div className="welcome__prompts">
              {PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="prompt-chip"
                  onClick={() => onSend(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {messages.map((message) => (
          <Message
            key={message.id}
            message={message}
            speakingId={speakingId}
            onSpeak={onSpeak}
            onStopSpeak={onStopSpeak}
          />
        ))}

        {sending && streamText ? (
          <div className="msg msg--melissa">
            <Avatar size={30} state="speaking" />
            <div className="msg__body">
              <div className="msg__bubble">
                <RichText text={streamText} />
                <span className="caret" />
              </div>
            </div>
          </div>
        ) : null}

        {sending && !streamText ? (
          <div className="msg msg--melissa">
            <Avatar size={30} state="thinking" />
            <div className="msg__body">
              <div className="msg__bubble msg__bubble--typing">
                <span className="typing">
                  <i />
                  <i />
                  <i />
                </span>
              </div>
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="chat-error">
            <p>{error}</p>
            <button type="button" className="btn btn--ghost" onClick={onRetry}>
              <Icon name="refresh" size={15} /> Try again
            </button>
          </div>
        ) : null}
      </div>

      <div className="composer-wrap">
        {listening ? (
          <div className="listening-bar">
            <span className="listening-bar__wave">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
            <span>{interim || 'I’m listening…'}</span>
            <button type="button" onClick={onMic} className="listening-bar__stop">
              Stop
            </button>
          </div>
        ) : null}

        <form className="composer" onSubmit={submit}>
          <button
            type="button"
            className={`composer__mic${listening ? ' is-live' : ''}`}
            onClick={onMic}
            aria-label={listening ? 'Stop listening' : 'Speak to Melissa'}
            title={
              speechRecognitionSupported
                ? 'Speak to Melissa'
                : 'Voice input isn’t available here — use your keyboard’s mic'
            }
          >
            <Icon name={listening ? 'stop' : 'mic'} size={20} />
          </button>

          <textarea
            ref={textareaRef}
            value={draft}
            rows={1}
            placeholder={listening ? 'Listening…' : 'Message Melissa…'}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                submit();
              }
            }}
          />

          <button
            type="submit"
            className="composer__send"
            disabled={!draft.trim() || sending}
            aria-label="Send message"
          >
            <Icon name="send" size={19} />
          </button>
        </form>

        <div className="composer-meta">
          <button
            type="button"
            className={`meta-chip${settings.autoSpeak ? ' is-on' : ''}`}
            onClick={onToggleAutoSpeak}
            aria-pressed={settings.autoSpeak}
          >
            <Icon name={settings.autoSpeak ? 'volume' : 'mute'} size={13} />
            {settings.autoSpeak ? 'Voice on' : 'Voice off'}
          </button>
          <span className="composer-meta__hint">
            {speechRecognitionSupported
              ? settings.handsFree
                ? 'Hands-free is on — say “Melissa…”'
                : 'Tap the mic and speak'
              : 'No voice input here — use your keyboard’s mic, or type'}
          </span>
        </div>
      </div>
    </section>
  );
}
