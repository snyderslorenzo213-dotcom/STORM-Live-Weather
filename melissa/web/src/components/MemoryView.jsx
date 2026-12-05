import { useMemo, useState } from 'react';
import { Card, Chip, EmptyState, Toggle } from './ui.jsx';
import { Icon } from './Icons.jsx';
import { shortDue } from '../lib/format.js';

const CATEGORIES = ['all', 'person', 'preference', 'routine', 'goal', 'work', 'health', 'fact'];

export default function MemoryView({
  memories,
  memoryEnabled,
  onToggleMemory,
  onAdd,
  onDelete,
  onPin,
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [draft, setDraft] = useState('');

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return memories.filter((memory) => {
      if (category !== 'all' && memory.category !== category) return false;
      if (!needle) return true;
      return memory.text.toLowerCase().includes(needle);
    });
  }, [memories, query, category]);

  const submit = (event) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    onAdd(text);
  };

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <p className="page-head__eyebrow">{memories.length} memories kept</p>
          <h1>Memory book</h1>
        </div>
      </header>

      <Card className="memory-toggle">
        <Toggle
          checked={memoryEnabled}
          onChange={onToggleMemory}
          label="Remember new things"
          hint={
            memoryEnabled
              ? 'I quietly keep the important things you tell me.'
              : 'Paused — I won’t save anything new, and won’t use saved memories in chat.'
          }
        />
      </Card>

      <form className="inline-add" onSubmit={submit}>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Something I should remember…"
          aria-label="New memory"
        />
        <button type="submit" className="icon-btn" aria-label="Add memory" disabled={!draft.trim()}>
          <Icon name="plus" size={18} />
        </button>
      </form>

      <div className="search">
        <Icon name="search" size={16} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search my memory"
          aria-label="Search memories"
        />
      </div>

      <div className="chip-row">
        {CATEGORIES.map((option) => (
          <Chip key={option} active={category === option} onClick={() => setCategory(option)}>
            {option === 'all' ? 'All' : option.charAt(0).toUpperCase() + option.slice(1)}
          </Chip>
        ))}
      </div>

      {filtered.length ? (
        <ul className="memory-list">
          {filtered.map((memory) => (
            <li key={memory.id} className={`memory${memory.pinned ? ' is-pinned' : ''}`}>
              <div className="memory__top">
                <span className="memory__tag">{memory.category}</span>
                <span className="memory__when">{shortDue(memory.created_at)}</span>
              </div>
              <p>{memory.text}</p>
              <div className="memory__actions">
                <button
                  type="button"
                  className={`icon-btn${memory.pinned ? ' is-on' : ''}`}
                  onClick={() => onPin(memory)}
                  aria-label={memory.pinned ? 'Unpin memory' : 'Pin memory'}
                >
                  <Icon name="star" size={15} />
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn--danger"
                  onClick={() => onDelete(memory)}
                  aria-label="Forget this memory"
                >
                  <Icon name="trash" size={15} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon="memory" title={memories.length ? 'Nothing matches that' : 'An empty book, for now'}>
          {memories.length
            ? 'Try another word or category.'
            : 'Tell me things in chat — “remember that my sister’s birthday is 3 May” — or add one above.'}
        </EmptyState>
      )}
    </section>
  );
}
