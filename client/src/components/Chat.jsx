import { useEffect, useRef, useState } from 'react';
import { Lock, MessageCircle, Send } from 'lucide-react';

export default function Chat({
  messages,
  phase,
  isDrawer,
  hasGuessed,
  onSendMessage,
}) {
  const [text, setText] = useState('');
  const listRef = useRef(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  const isPrivateChannel = phase === 'drawing' && (isDrawer || hasGuessed);

  const placeholder =
    phase !== 'drawing'
      ? 'Say hi in chat...'
      : isDrawer
        ? 'Chat with guessers (no spoilers)'
        : hasGuessed
          ? 'Guessed chat (private)...'
          : 'Type your guess here...';

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onSendMessage(trimmed);
    setText('');
  };

  return (
    <aside className="studio-card game-panel chat-panel" aria-label="Chat and guesses">
      <div className="chat-header">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <MessageCircle size={17} />
          Chat &amp; Guesses
        </span>
        {isPrivateChannel && (
          <span className="chat-private-badge" title="Only players who guessed and the drawer see messages here">
            <Lock size={11} />
            Private
          </span>
        )}
      </div>

      <div className="chat-messages" ref={listRef} role="log" aria-live="polite">
        {messages.length === 0 ? (
          <div className="chat-empty">
            {phase === 'drawing' && !isDrawer
              ? 'Take a guess to earn bonus points!'
              : 'Messages and guesses will appear here.'}
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className={`chat-msg ${msg.type || 'chat'}`}>
              {msg.type === 'guessed_chat' && (
                <Lock size={11} style={{ marginRight: 4, verticalAlign: '-1px' }} />
              )}
              {(msg.type === 'chat' || msg.type === 'guessed_chat') && msg.playerName && (
                <span className="chat-msg-author">{msg.playerName}:</span>
              )}
              <span>{msg.text}</span>
            </div>
          ))
        )}
      </div>

      <form className="chat-form" onSubmit={handleSubmit}>
        <input
          type="text"
          className="input-field chat-input"
          placeholder={placeholder}
          maxLength={160}
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoComplete="off"
        />
        <button
          type="submit"
          className={`btn btn-sm ${phase === 'drawing' && !isDrawer && !hasGuessed ? 'btn-success' : 'btn-secondary'}`}
          disabled={!text.trim()}
          aria-label="Send message"
        >
          <Send size={15} />
        </button>
      </form>
    </aside>
  );
}
