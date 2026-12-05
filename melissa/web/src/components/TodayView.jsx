import { useState } from 'react';
import { Card, Chip, EmptyState, Sheet } from './ui.jsx';
import { Icon } from './Icons.jsx';
import { RichText } from './ChatView.jsx';
import { dayHeading, isOverdue, localDateTimeInput, shortDue } from '../lib/format.js';

export default function TodayView({
  tasks,
  reminders,
  notes,
  plan,
  planLoading,
  suggestions,
  suggestionsLoading,
  notifications,
  onEnableNotifications,
  onRefreshPlan,
  onRefreshSuggestions,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onAddReminder,
  onToggleReminder,
  onDeleteReminder,
  onAddNote,
  onDeleteNote,
  onAsk,
}) {
  const [taskDraft, setTaskDraft] = useState('');
  const [reminderOpen, setReminderOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [reminderForm, setReminderForm] = useState({
    text: '',
    dueAt: localDateTimeInput(),
  });
  const [noteForm, setNoteForm] = useState({ title: '', body: '' });

  const openTasks = tasks.filter((task) => !task.done);

  const submitTask = (event) => {
    event.preventDefault();
    const title = taskDraft.trim();
    if (!title) return;
    setTaskDraft('');
    onAddTask(title);
  };

  const submitReminder = (event) => {
    event.preventDefault();
    if (!reminderForm.text.trim() || !reminderForm.dueAt) return;
    onAddReminder({
      text: reminderForm.text.trim(),
      dueAt: new Date(reminderForm.dueAt).toISOString(),
    });
    setReminderForm({ text: '', dueAt: localDateTimeInput() });
    setReminderOpen(false);
  };

  const submitNote = (event) => {
    event.preventDefault();
    if (!noteForm.title.trim() && !noteForm.body.trim()) return;
    onAddNote({ title: noteForm.title.trim() || 'Note', body: noteForm.body.trim() });
    setNoteForm({ title: '', body: '' });
    setNoteOpen(false);
  };

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <p className="page-head__eyebrow">{dayHeading()}</p>
          <h1>Today</h1>
        </div>
        <button
          type="button"
          className={`icon-btn${notifications === 'granted' ? ' is-on' : ''}`}
          onClick={onEnableNotifications}
          aria-label="Enable reminder notifications"
          title={
            notifications === 'granted'
              ? 'Notifications are on'
              : 'Tap to let Melissa remind you'
          }
        >
          <Icon name="bell" size={19} />
        </button>
      </header>

      <Card
        className="plan-card"
        title="Melissa’s plan"
        action={
          <button
            type="button"
            className="icon-btn"
            onClick={onRefreshPlan}
            aria-label="Rebuild today's plan"
          >
            <Icon name="refresh" size={16} className={planLoading ? 'spin' : ''} />
          </button>
        }
      >
        {planLoading && !plan ? (
          <p className="muted">Putting the day in order…</p>
        ) : plan ? (
          <>
            <RichText text={plan.text} />
            {!plan.generated ? (
              <p className="plan-card__note">
                Basic plan — my AI engine is still waking up. Tap refresh in a moment for the
                full version.
              </p>
            ) : null}
          </>
        ) : (
          <p className="muted">Nothing planned yet. Tap refresh and I&apos;ll shape the day.</p>
        )}
      </Card>

      <Card
        title="Ideas for you"
        action={
          <button
            type="button"
            className="text-btn"
            onClick={onRefreshSuggestions}
            disabled={suggestionsLoading}
          >
            {suggestionsLoading ? 'Thinking…' : 'Refresh'}
          </button>
        }
      >
        <div className="suggestions">
          {(suggestions?.items || []).map((item, index) => (
            <button
              key={`${item.title}-${index}`}
              type="button"
              className="suggestion"
              onClick={() => onAsk(`${item.title}. ${item.detail}`)}
            >
              <span className="suggestion__icon">
                <Icon name="sparkles" size={16} />
              </span>
              <span className="suggestion__text">
                <strong>{item.title}</strong>
                <em>{item.detail}</em>
              </span>
            </button>
          ))}
          {!suggestions?.items?.length ? (
            <p className="muted">Tap refresh and I&apos;ll suggest something useful.</p>
          ) : null}
        </div>
      </Card>

      <Card
        title="Reminders"
        action={
          <button type="button" className="text-btn" onClick={() => setReminderOpen(true)}>
            <Icon name="plus" size={14} /> Add
          </button>
        }
      >
        {reminders.length ? (
          <ul className="list">
            {reminders.map((reminder) => (
              <li key={reminder.id} className={`list-item${isOverdue(reminder.due_at) ? ' is-due' : ''}`}>
                <button
                  type="button"
                  className="list-item__check"
                  onClick={() => onToggleReminder(reminder)}
                  aria-label="Mark reminder done"
                >
                  <Icon name="check" size={14} />
                </button>
                <span className="list-item__text">
                  <strong>{reminder.text}</strong>
                  <em>
                    <Icon name="clock" size={12} /> {shortDue(reminder.due_at)}
                  </em>
                </span>
                <button
                  type="button"
                  className="icon-btn icon-btn--danger"
                  onClick={() => onDeleteReminder(reminder)}
                  aria-label="Delete reminder"
                >
                  <Icon name="trash" size={15} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon="bell" title="Nothing to remind you about">
            Ask me in chat — “remind me to call Mom tomorrow at 6pm” — and I&apos;ll keep it.
          </EmptyState>
        )}
      </Card>

      <Card
        title={`Tasks${openTasks.length ? ` · ${openTasks.length} open` : ''}`}
        action={
          <button type="button" className="text-btn" onClick={() => setNoteOpen(true)}>
            <Icon name="note" size={14} /> Note
          </button>
        }
      >
        <form className="inline-add" onSubmit={submitTask}>
          <input
            value={taskDraft}
            onChange={(event) => setTaskDraft(event.target.value)}
            placeholder="Add a task…"
            aria-label="New task"
          />
          <button type="submit" className="icon-btn" aria-label="Add task" disabled={!taskDraft.trim()}>
            <Icon name="plus" size={18} />
          </button>
        </form>

        {tasks.length ? (
          <ul className="list">
            {tasks.map((task) => (
              <li key={task.id} className={`list-item${task.done ? ' is-done' : ''}`}>
                <button
                  type="button"
                  className="list-item__check"
                  onClick={() => onToggleTask(task)}
                  aria-label={task.done ? 'Mark task not done' : 'Mark task done'}
                >
                  {task.done ? <Icon name="check" size={14} /> : null}
                </button>
                <span className="list-item__text">
                  <strong>{task.title}</strong>
                  {task.due_at ? (
                    <em>
                      <Icon name="clock" size={12} /> {shortDue(task.due_at)}
                    </em>
                  ) : null}
                </span>
                <button
                  type="button"
                  className="icon-btn icon-btn--danger"
                  onClick={() => onDeleteTask(task)}
                  aria-label="Delete task"
                >
                  <Icon name="trash" size={15} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon="check" title="A clean slate">
            Add the first thing you want to get done today.
          </EmptyState>
        )}
      </Card>

      <Card title="Notes">
        {notes.length ? (
          <ul className="note-list">
            {notes.slice(0, 6).map((note) => (
              <li key={note.id} className="note">
                <div>
                  <strong>{note.title}</strong>
                  {note.body ? <p>{note.body}</p> : null}
                </div>
                <button
                  type="button"
                  className="icon-btn icon-btn--danger"
                  onClick={() => onDeleteNote(note)}
                  aria-label="Delete note"
                >
                  <Icon name="trash" size={15} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon="note" title="No notes yet">
            Capture a thought and I&apos;ll keep it with your day.
          </EmptyState>
        )}
      </Card>

      <Sheet
        open={reminderOpen}
        onClose={() => setReminderOpen(false)}
        title="New reminder"
        footer={
          <button type="submit" form="reminder-form" className="btn btn--primary btn--block">
            Set reminder
          </button>
        }
      >
        <form id="reminder-form" className="stack" onSubmit={submitReminder}>
          <label className="field">
            <span className="field__label">What should I remind you about?</span>
            <input
              value={reminderForm.text}
              onChange={(event) =>
                setReminderForm((form) => ({ ...form, text: event.target.value }))
              }
              placeholder="Call Mom"
              autoFocus
            />
          </label>
          <label className="field">
            <span className="field__label">When?</span>
            <input
              type="datetime-local"
              value={reminderForm.dueAt}
              onChange={(event) =>
                setReminderForm((form) => ({ ...form, dueAt: event.target.value }))
              }
            />
          </label>
          <p className="fine">
            I&apos;ll notify you while MELISSA is open on your phone, and keep the reminder here
            either way.
          </p>
        </form>
      </Sheet>

      <Sheet
        open={noteOpen}
        onClose={() => setNoteOpen(false)}
        title="New note"
        footer={
          <button type="submit" form="note-form" className="btn btn--primary btn--block">
            Save note
          </button>
        }
      >
        <form id="note-form" className="stack" onSubmit={submitNote}>
          <label className="field">
            <span className="field__label">Title</span>
            <input
              value={noteForm.title}
              onChange={(event) => setNoteForm((form) => ({ ...form, title: event.target.value }))}
              placeholder="Ideas for the week"
            />
          </label>
          <label className="field">
            <span className="field__label">Note</span>
            <textarea
              rows={5}
              value={noteForm.body}
              onChange={(event) => setNoteForm((form) => ({ ...form, body: event.target.value }))}
              placeholder="Write it down…"
            />
          </label>
        </form>
      </Sheet>
    </section>
  );
}
