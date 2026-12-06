import { useCallback, useEffect, useRef, useState } from 'react';
import ChatView from './components/ChatView.jsx';
import TodayView from './components/TodayView.jsx';
import MemoryView from './components/MemoryView.jsx';
import SettingsView from './components/SettingsView.jsx';
import ConversationsSheet from './components/ConversationsSheet.jsx';
import Onboarding from './components/Onboarding.jsx';
import Avatar from './components/Avatar.jsx';
import { Icon } from './components/Icons.jsx';
import { api, streamChat } from './lib/api.js';
import {
  createRecognizer,
  languageTag,
  pickVoice,
  speak,
  speechRecognitionSupported,
  stopSpeaking,
  voiceErrorMessage,
  watchVoices,
} from './lib/voice.js';

const TABS = [
  { id: 'chat', label: 'Chat', icon: 'chat' },
  { id: 'today', label: 'Today', icon: 'today' },
  { id: 'memory', label: 'Memory', icon: 'memory' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

const EMPTY_SETTINGS = {
  onboarded: false,
  ownerName: '',
  city: 'Cape Town',
  businessName: '',
  businessTagline: '',
  businessHours: '09:00 - 17:00',
  language: 'auto',
  warmth: 72,
  playfulness: 58,
  directness: 55,
  formality: 45,
  brevity: 55,
  personaNotes: '',
  accent: 'amber',
  voiceEnabled: true,
  autoSpeak: true,
  voiceName: '',
  rate: 1,
  pitch: 1,
  memoryEnabled: true,
  proactive: true,
  handsFree: false,
};

export default function App() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [settings, setSettings] = useState(EMPTY_SETTINGS);
  const [greeting, setGreeting] = useState('');
  const [conversations, setConversations] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [memories, setMemories] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [notes, setNotes] = useState([]);
  const [ai, setAi] = useState({ ready: false, model: '' });
  const [tab, setTab] = useState('chat');
  const [sending, setSending] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [chatError, setChatError] = useState('');
  const [lastSent, setLastSent] = useState('');
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [speaking, setSpeaking] = useState(false);
  const [speakingId, setSpeakingId] = useState(null);
  const [voices, setVoices] = useState([]);
  const [conversationsOpen, setConversationsOpen] = useState(false);
  const [plan, setPlan] = useState(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [suggestions, setSuggestions] = useState(null);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [notifications, setNotifications] = useState('default');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  const recognitionRef = useRef(null);
  const sendRef = useRef(() => {});
  const speakingRef = useRef(false);
  const sendingRef = useRef(false);
  const settingsTimer = useRef(null);
  const pendingSettings = useRef({});
  const toastTimer = useRef(null);
  const voiceWarned = useRef(false);

  const showToast = useCallback((message) => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  /* ---------------------------------------------------------------- */
  /* Bootstrap                                                         */
  /* ---------------------------------------------------------------- */

  const applyBootstrap = useCallback((data) => {
    setSettings({ ...EMPTY_SETTINGS, ...data.settings });
    setGreeting(data.greeting);
    setConversations(data.conversations || []);
    setMemories(data.memories || []);
    setTasks(data.tasks || []);
    setReminders(data.reminders || []);
    setNotes(data.notes || []);
    setAi(data.ai || { ready: false, model: '' });
  }, []);

  const refreshAll = useCallback(async () => {
    const data = await api.bootstrap();
    applyBootstrap(data);
    return data;
  }, [applyBootstrap]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await api.bootstrap();
        if (cancelled) return;
        applyBootstrap(data);
        if (data.settings.onboarded && data.conversations?.[0]) {
          setActiveId(data.conversations[0].id);
          const history = await api.conversations.messages(data.conversations[0].id);
          if (!cancelled) setMessages(history);
        }
      } catch (error) {
        if (!cancelled) setLoadError(error.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyBootstrap]);

  // Voices can arrive late on Android (and Huawei phones rarely announce them),
  // so subscribe instead of reading the list once.
  useEffect(() => watchVoices(setVoices), []);

  useEffect(() => {
    document.documentElement.dataset.accent = settings.accent || 'amber';
  }, [settings.accent]);

  useEffect(() => {
    if (!('Notification' in window)) {
      setNotifications('unsupported');
      return;
    }
    setNotifications(Notification.permission);
  }, []);

  // Keep checking until the local model has finished loading.
  useEffect(() => {
    if (ai.ready) return undefined;
    const id = setInterval(async () => {
      try {
        const status = await api.aiStatus();
        if (status.ready) setAi(status);
      } catch {
        /* still starting */
      }
    }, 6000);
    return () => clearInterval(id);
  }, [ai.ready]);

  /* ---------------------------------------------------------------- */
  /* Settings                                                          */
  /* ---------------------------------------------------------------- */

  const updateSettings = useCallback((patch) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    pendingSettings.current = { ...pendingSettings.current, ...patch };
    clearTimeout(settingsTimer.current);
    settingsTimer.current = setTimeout(async () => {
      const body = pendingSettings.current;
      pendingSettings.current = {};
      setSaving(true);
      try {
        await api.updateSettings(body);
      } catch (error) {
        showToast(error.message);
      } finally {
        setSaving(false);
      }
    }, 450);
  }, [showToast]);

  const completeOnboarding = async (patch) => {
    try {
      const saved = await api.updateSettings(patch);
      setSettings({ ...EMPTY_SETTINGS, ...saved });
      const data = await api.bootstrap();
      applyBootstrap(data);
    } catch (error) {
      showToast(error.message);
    }
  };

  /* ---------------------------------------------------------------- */
  /* Voice                                                             */
  /* ---------------------------------------------------------------- */

  const speakText = useCallback(
    (text, id = null, quiet = false) => {
      if (!settings.voiceEnabled) {
        showToast('Spoken replies are switched off in Settings.');
        return;
      }
      const warn = (reason) => {
        // Automatic replies only explain a broken voice once per session.
        if (quiet && voiceWarned.current) return;
        voiceWarned.current = true;
        showToast(voiceErrorMessage(reason));
      };

      const lang = languageTag(settings.language);
      const voice = pickVoice(voices, lang, settings.voiceName);
      const result = speak(text, {
        voice,
        lang,
        rate: settings.rate,
        pitch: settings.pitch,
        onStart: () => {
          setSpeaking(true);
          speakingRef.current = true;
          setSpeakingId(id);
        },
        onEnd: () => {
          setSpeaking(false);
          speakingRef.current = false;
          setSpeakingId(null);
        },
        onError: warn,
      });
      if (!result.queued) warn(result.reason);
    },
    [settings, voices, showToast]
  );

  const stopSpeak = useCallback(() => {
    stopSpeaking();
    setSpeaking(false);
    speakingRef.current = false;
    setSpeakingId(null);
  }, []);

  /* ---------------------------------------------------------------- */
  /* Chat                                                              */
  /* ---------------------------------------------------------------- */

  const sendMessage = useCallback(
    async (rawText) => {
      const text = String(rawText || '').trim();
      if (!text || sendingRef.current) return;

      setChatError('');
      setLastSent(text);
      setSending(true);
      sendingRef.current = true;
      setStreamText('');

      const optimistic = {
        id: `temp-${Date.now()}`,
        role: 'user',
        content: text,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimistic]);

      let buffer = '';
      let failure = null;
      let completed = false;

      try {
        await streamChat({
          conversationId: activeId,
          text,
          onStart: (event) => {
            setActiveId(event.conversation.id);
            setConversations((prev) => {
              const exists = prev.some((c) => c.id === event.conversation.id);
              const now = new Date().toISOString();
              if (exists) {
                return prev.map((c) =>
                  c.id === event.conversation.id ? { ...c, updated_at: now } : c
                );
              }
              return [{ ...event.conversation, message_count: 1, updated_at: now }, ...prev];
            });
          },
          onToken: (token) => {
            buffer += token;
            setStreamText(buffer);
          },
          onDone: (event) => {
            completed = true;
            const assistant = {
              ...event.message,
              reminderLabel: event.reminder?.dueLabel || null,
            };
            setMessages((prev) => [
              ...prev.filter((m) => m.id !== optimistic.id),
              event.userMessage || optimistic,
              assistant,
            ]);
            setStreamText('');
            if (event.reminder) {
              setReminders((prev) => [...prev, event.reminder]);
              showToast(`Reminder set · ${event.reminder.dueLabel}`);
            }
            if (event.memorySaved) {
              setMemories((prev) => [
                {
                  id: `fresh-${Date.now()}`,
                  text: event.memorySaved,
                  category: 'fact',
                  pinned: false,
                  created_at: new Date().toISOString(),
                },
                ...prev,
              ]);
            }
            api.conversations.list().then(setConversations).catch(() => {});
            if (settings.autoSpeak && settings.voiceEnabled) {
              speakText(event.message.content, event.message.id, true);
            }
          },
          onError: (message) => {
            failure = message;
          },
        });
      } catch (error) {
        failure = error.message;
      } finally {
        setSending(false);
        sendingRef.current = false;
        setStreamText('');
      }

      if (failure || !completed) {
        setChatError(failure || 'The reply broke off. Try again?');
        setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      }
    },
    [activeId, settings.autoSpeak, settings.voiceEnabled, speakText, showToast]
  );

  sendRef.current = sendMessage;

  const toggleMic = useCallback(() => {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    if (!speechRecognitionSupported) {
      showToast('This browser can’t do voice input. Use your keyboard’s mic to dictate, or type.');
      return;
    }
    stopSpeaking();
    setSpeaking(false);
    speakingRef.current = false;
    setInterim('');

    const recognizer = createRecognizer({
      lang: languageTag(settings.language),
      continuous: false,
      interimResults: true,
      onResult: ({ finalText, interimText }) => {
        if (interimText) setInterim(interimText);
        if (finalText) {
          setInterim('');
          sendRef.current(finalText);
        }
      },
      onEnd: () => {
        setListening(false);
        setInterim('');
        recognitionRef.current = null;
      },
      onError: (error) => {
        setListening(false);
        setInterim('');
        if (error === 'aborted') return;
        if (error === 'not-allowed' || error === 'service-not-allowed') {
          showToast('Mic permission is blocked. Allow it in your browser settings.');
        } else if (error === 'no-speech') {
          showToast('I didn’t catch that — try again.');
        } else if (['language-not-supported', 'network', 'audio-capture'].includes(error)) {
          showToast(voiceErrorMessage(error));
        } else {
          showToast('Voice input had a hiccup. You can type too.');
        }
      },
    });

    if (!recognizer) return;
    recognitionRef.current = recognizer;
    setListening(true);
    try {
      recognizer.start();
    } catch {
      setListening(false);
      showToast('Could not start listening. Try again.');
    }
  }, [listening, settings.language, showToast]);

  // Hands-free: listen for "Melissa …" while the app is open.
  useEffect(() => {
    if (!settings.handsFree || !speechRecognitionSupported) return undefined;
    let active = true;
    let recognizer = null;

    const start = () => {
      if (!active) return;
      recognizer = createRecognizer({
        lang: languageTag(settings.language),
        continuous: true,
        interimResults: false,
        onResult: ({ finalText }) => {
          if (!finalText || speakingRef.current || sendingRef.current) return;
          const match = finalText.match(/^\s*(?:hey\s+|hi\s+)?melissa[,\s]*(.*)$/i);
          if (match) {
            const rest = match[1].trim();
            sendRef.current(rest || 'Hi Melissa');
          }
        },
        onEnd: () => {
          if (active) setTimeout(start, 700);
        },
        onError: (error) => {
          if (error === 'not-allowed' || error === 'service-not-allowed') {
            active = false;
            showToast('Hands-free needs microphone permission.');
          } else if (['network', 'language-not-supported', 'audio-capture'].includes(error)) {
            // Don't spin forever on a phone whose speech service can't run.
            active = false;
            showToast(voiceErrorMessage(error));
          }
        },
      });
      try {
        recognizer?.start();
      } catch {
        /* the onEnd handler retries */
      }
    };

    start();
    return () => {
      active = false;
      try {
        recognizer?.stop();
      } catch {
        /* ignore */
      }
    };
  }, [settings.handsFree, settings.language, showToast]);

  /* ---------------------------------------------------------------- */
  /* Conversations                                                     */
  /* ---------------------------------------------------------------- */

  const openConversation = async (conversation) => {
    setConversationsOpen(false);
    setChatError('');
    setStreamText('');
    setActiveId(conversation.id);
    setTab('chat');
    try {
      const history = await api.conversations.messages(conversation.id);
      setMessages(history);
    } catch (error) {
      showToast(error.message);
    }
  };

  const newChat = () => {
    setConversationsOpen(false);
    setActiveId(null);
    setMessages([]);
    setChatError('');
    setStreamText('');
    setTab('chat');
  };

  const deleteConversation = async (conversation) => {
    if (!window.confirm(`Delete “${conversation.title}”?`)) return;
    try {
      await api.conversations.remove(conversation.id);
      setConversations((prev) => prev.filter((c) => c.id !== conversation.id));
      if (conversation.id === activeId) {
        setActiveId(null);
        setMessages([]);
      }
    } catch (error) {
      showToast(error.message);
    }
  };

  /* ---------------------------------------------------------------- */
  /* Today                                                             */
  /* ---------------------------------------------------------------- */

  const loadPlan = useCallback(async (refresh = false) => {
    setPlanLoading(true);
    try {
      const data = await api.plan(refresh);
      setPlan(data);
    } catch (error) {
      showToast(error.message);
    } finally {
      setPlanLoading(false);
    }
  }, [showToast]);

  const loadSuggestions = useCallback(async (refresh = false) => {
    setSuggestionsLoading(true);
    try {
      const data = await api.suggestions(refresh);
      setSuggestions(data);
    } catch (error) {
      showToast(error.message);
    } finally {
      setSuggestionsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (tab !== 'today') return;
    let cancelled = false;
    (async () => {
      if (!plan) await loadPlan();
      if (cancelled) return;
      if (!suggestions && settings.proactive) await loadSuggestions();
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, plan, suggestions, settings.proactive, loadPlan, loadSuggestions]);

  useEffect(() => {
    if (tab !== 'memory') return;
    api
      .memories.list()
      .then(setMemories)
      .catch(() => {});
  }, [tab]);

  const addTask = async (title) => {
    try {
      const task = await api.tasks.create({ title });
      setTasks((prev) => [...prev, task]);
    } catch (error) {
      showToast(error.message);
    }
  };

  const toggleTask = async (task) => {
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, done: !t.done } : t)));
    try {
      await api.tasks.update(task.id, { done: !task.done });
    } catch (error) {
      showToast(error.message);
    }
  };

  const deleteTask = async (task) => {
    setTasks((prev) => prev.filter((t) => t.id !== task.id));
    try {
      await api.tasks.remove(task.id);
    } catch (error) {
      showToast(error.message);
    }
  };

  const addReminder = async (payload) => {
    try {
      const reminder = await api.reminders.create(payload);
      setReminders((prev) => [...prev, reminder].sort((a, b) => a.due_at.localeCompare(b.due_at)));
      showToast('Reminder set.');
    } catch (error) {
      showToast(error.message);
    }
  };

  const toggleReminder = async (reminder) => {
    setReminders((prev) => prev.filter((r) => r.id !== reminder.id));
    try {
      await api.reminders.update(reminder.id, { done: true });
    } catch (error) {
      showToast(error.message);
    }
  };

  const deleteReminder = async (reminder) => {
    setReminders((prev) => prev.filter((r) => r.id !== reminder.id));
    try {
      await api.reminders.remove(reminder.id);
    } catch (error) {
      showToast(error.message);
    }
  };

  const addNote = async (payload) => {
    try {
      const note = await api.notes.create(payload);
      setNotes((prev) => [note, ...prev]);
      showToast('Note saved.');
    } catch (error) {
      showToast(error.message);
    }
  };

  const deleteNote = async (note) => {
    setNotes((prev) => prev.filter((n) => n.id !== note.id));
    try {
      await api.notes.remove(note.id);
    } catch (error) {
      showToast(error.message);
    }
  };

  /* ---------------------------------------------------------------- */
  /* Memory                                                            */
  /* ---------------------------------------------------------------- */

  const addMemory = async (text) => {
    try {
      const memory = await api.memories.create(text, 'fact');
      setMemories((prev) => (memory.duplicate ? prev : [memory, ...prev]));
      showToast(memory.duplicate ? 'I already remember that.' : 'Saved to my memory book.');
    } catch (error) {
      showToast(error.message);
    }
  };

  const deleteMemory = async (memory) => {
    setMemories((prev) => prev.filter((m) => m.id !== memory.id));
    try {
      await api.memories.remove(memory.id);
    } catch (error) {
      showToast(error.message);
    }
  };

  const pinMemory = async (memory) => {
    setMemories((prev) =>
      prev.map((m) => (m.id === memory.id ? { ...m, pinned: !m.pinned } : m))
    );
    try {
      await api.memories.update(memory.id, { pinned: !memory.pinned });
    } catch (error) {
      showToast(error.message);
    }
  };

  /* ---------------------------------------------------------------- */
  /* Reminder notifications                                            */
  /* ---------------------------------------------------------------- */

  const showReminderNotification = useCallback(async (reminder) => {
    showToast(`Reminder: ${reminder.text}`);
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      const registration = await navigator.serviceWorker?.ready;
      const options = {
        body: reminder.text,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: `melissa-reminder-${reminder.id}`,
      };
      if (registration?.showNotification) {
        await registration.showNotification('Melissa · reminder', options);
      } else {
        new Notification('Melissa · reminder', options);
      }
    } catch {
      /* the in-app toast already covered it */
    }
  }, [showToast]);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      if (cancelled) return;
      try {
        const due = await api.reminders.due();
        if (!due.length) return;
        setReminders((prev) => prev.filter((r) => !due.some((d) => d.id === r.id)));
        for (const reminder of due) showReminderNotification(reminder);
        if (settings.autoSpeak && settings.voiceEnabled) {
          speakText(`Reminder: ${due[0].text}`, null, true);
        }
      } catch {
        /* offline — try again on the next tick */
      }
    };
    tick();
    const id = setInterval(tick, 25000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [settings.autoSpeak, settings.voiceEnabled, showReminderNotification, speakText]);

  const enableNotifications = async () => {
    if (!('Notification' in window)) {
      showToast('This browser does not support notifications.');
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      setNotifications(permission);
      if (permission === 'granted') showToast('Notifications are on.');
      else if (permission === 'denied') showToast('Notifications are blocked in your browser settings.');
    } catch {
      showToast('Could not ask for notification permission.');
    }
  };

  /* ---------------------------------------------------------------- */
  /* Backup                                                            */
  /* ---------------------------------------------------------------- */

  const exportData = async () => {
    try {
      const data = await api.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `melissa-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      showToast('Backup downloaded.');
    } catch (error) {
      showToast(error.message);
    }
  };

  const importFile = async (file) => {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      await api.importData(data);
      const fresh = await refreshAll();
      setMessages([]);
      setActiveId(fresh.conversations?.[0]?.id || null);
      if (fresh.conversations?.[0]) {
        setMessages(await api.conversations.messages(fresh.conversations[0].id));
      }
      showToast('Backup restored.');
    } catch (error) {
      showToast(`Could not restore: ${error.message}`);
    }
  };

  const wipe = async (what) => {
    try {
      await api.wipe(what);
      if (what !== 'memories') {
        setMessages([]);
        setActiveId(null);
      }
      await refreshAll();
      showToast(what === 'memories' ? 'Memory book cleared.' : 'Done.');
    } catch (error) {
      showToast(error.message);
    }
  };

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  if (loading) {
    return (
      <div className="boot">
        <Avatar size={104} state="thinking" />
        <p>Waking Melissa up…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="boot">
        <Avatar size={88} />
        <p>{loadError}</p>
        <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
          Try again
        </button>
      </div>
    );
  }

  if (!settings.onboarded) {
    return <Onboarding settings={settings} saving={false} onDone={completeOnboarding} />;
  }

  return (
    <div className="app">
      <div className="app__aura" aria-hidden="true" />

      <main className="app__main">
        {tab === 'chat' ? (
          <ChatView
            settings={settings}
            greeting={greeting}
            messages={messages}
            streamText={streamText}
            sending={sending}
            error={chatError}
            aiReady={ai.ready}
            listening={listening}
            interim={interim}
            speaking={speaking}
            speakingId={speakingId}
            onSend={sendMessage}
            onRetry={() => sendMessage(lastSent)}
            onStop={() => recognitionRef.current?.stop()}
            onMic={toggleMic}
            onSpeak={(message) => speakText(message.content, message.id)}
            onStopSpeak={stopSpeak}
            onNewChat={newChat}
            onOpenConversations={() => setConversationsOpen(true)}
            onToggleAutoSpeak={() => updateSettings({ autoSpeak: !settings.autoSpeak })}
          />
        ) : null}

        {tab === 'today' ? (
          <TodayView
            tasks={tasks}
            reminders={reminders}
            notes={notes}
            plan={plan}
            planLoading={planLoading}
            suggestions={suggestions}
            suggestionsLoading={suggestionsLoading}
            notifications={notifications}
            onEnableNotifications={enableNotifications}
            onRefreshPlan={() => loadPlan(true)}
            onRefreshSuggestions={() => loadSuggestions(true)}
            onAddTask={addTask}
            onToggleTask={toggleTask}
            onDeleteTask={deleteTask}
            onAddReminder={addReminder}
            onToggleReminder={toggleReminder}
            onDeleteReminder={deleteReminder}
            onAddNote={addNote}
            onDeleteNote={deleteNote}
            onAsk={(text) => {
              setTab('chat');
              sendMessage(text);
            }}
          />
        ) : null}

        {tab === 'memory' ? (
          <MemoryView
            memories={memories}
            memoryEnabled={settings.memoryEnabled}
            onToggleMemory={(value) => updateSettings({ memoryEnabled: value })}
            onAdd={addMemory}
            onDelete={deleteMemory}
            onPin={pinMemory}
          />
        ) : null}

        {tab === 'settings' ? (
          <SettingsView
            settings={settings}
            ai={ai}
            voices={voices}
            notifications={notifications}
            saving={saving}
            onUpdate={updateSettings}
            onTestVoice={() =>
              speakText(
                settings.language === 'af' || settings.language === 'kaaps'
                  ? 'Hallo, ek is Melissa. Dis lekker om met jou te praat.'
                  : "Hi, I'm Melissa. It's good to talk to you."
              )
            }
            onExport={exportData}
            onImportFile={importFile}
            onWipe={wipe}
            onEnableNotifications={enableNotifications}
          />
        ) : null}
      </main>

      <nav className="tabbar" aria-label="Main navigation">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`tab${tab === item.id ? ' is-active' : ''}`}
            onClick={() => setTab(item.id)}
            aria-current={tab === item.id ? 'page' : undefined}
          >
            <Icon name={item.icon} size={21} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <ConversationsSheet
        open={conversationsOpen}
        onClose={() => setConversationsOpen(false)}
        conversations={conversations}
        activeId={activeId}
        onSelect={openConversation}
        onNew={newChat}
        onDelete={deleteConversation}
      />

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}
