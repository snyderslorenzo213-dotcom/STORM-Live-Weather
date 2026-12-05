import { Sheet } from './ui.jsx';
import { Icon } from './Icons.jsx';
import { shortDue } from '../lib/format.js';

export default function ConversationsSheet({
  open,
  onClose,
  conversations,
  activeId,
  onSelect,
  onNew,
  onDelete,
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Conversations">
      <button type="button" className="btn btn--primary btn--block" onClick={onNew}>
        <Icon name="plus" size={17} /> Start a new conversation
      </button>

      <div className="conv-list">
        {conversations.length ? (
          conversations.map((conversation) => (
            <div
              key={conversation.id}
              className={`conv${conversation.id === activeId ? ' is-active' : ''}`}
            >
              <button type="button" className="conv__main" onClick={() => onSelect(conversation)}>
                <span className="conv__title">{conversation.title}</span>
                <span className="conv__meta">
                  {conversation.message_count || 0} messages · {shortDue(conversation.updated_at)}
                </span>
              </button>
              <button
                type="button"
                className="icon-btn icon-btn--danger"
                onClick={() => onDelete(conversation)}
                aria-label={`Delete ${conversation.title}`}
              >
                <Icon name="trash" size={16} />
              </button>
            </div>
          ))
        ) : (
          <p className="sheet-empty">No conversations yet. Say hello and we&apos;ll begin.</p>
        )}
      </div>
    </Sheet>
  );
}
