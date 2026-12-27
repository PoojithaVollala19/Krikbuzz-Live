import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/client';

const MAX_CHAT_CHARS = 300;

export default function ChatPanel({
  matchId,
  messages,
  chatError,
  onReloadChat,
  user,
  loadingMatch,
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const listRef = useRef(null);
  const isAtBottomRef = useRef(true);

  function handleScroll() {
    const el = listRef.current;
    if (!el) return;
    isAtBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 40;
  }

  useEffect(() => {
    const el = listRef.current;
    if (el && isAtBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (sending) return;

    const trimmed = text.trim();
    if (!trimmed) {
      setSendError('Please enter a message before sending.');
      return;
    }
    if (trimmed.length > MAX_CHAT_CHARS) {
      setSendError(`Message must be ${MAX_CHAT_CHARS} characters or fewer.`);
      return;
    }

    setSending(true);
    setSendError('');
    isAtBottomRef.current = true;

    try {
      await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
        method: 'POST',
        body: { text: trimmed },
      });
      // Only clear input after successful send
      setText('');
    } catch (err) {
      if (err.status === 401) {
        setSendError('Session expired or not logged in. Please log in to chat.');
      } else if (err.status === 422) {
        setSendError(err.message || 'Message blocked by moderation.');
      } else if (err.status === 429) {
        setSendError(err.message || 'Rate limit: max 5 messages per 10 seconds.');
      } else {
        setSendError(err.message || 'Could not send message.');
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="card chat-card" aria-labelledby="chat-heading">
      <div className="feed-header">
        <h2 id="chat-heading" className="section-title">
          Fan Chat
        </h2>
        <span className="muted">{messages.length} messages</span>
      </div>

      {loadingMatch ? (
        <div className="empty-state" role="status">
          <p>Loading chat…</p>
        </div>
      ) : chatError ? (
        <div className="chat-load-error" role="alert">
          <p>{chatError}</p>
          <button type="button" className="btn-secondary" onClick={onReloadChat}>
            Retry
          </button>
        </div>
      ) : messages.length === 0 ? (
        <div className="empty-state" role="status">
          <p>No chat messages yet. Cheer on your team!</p>
        </div>
      ) : (
        <ol
          ref={listRef}
          onScroll={handleScroll}
          className="chat-list"
          aria-label="Fan chat messages"
        >
          {messages.map((m) => {
            const isMe = user && m.userId === user.id;
            const timeStr = m.createdAt
              ? new Date(m.createdAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : '';
            return (
              <li
                key={m.id}
                className={`chat-msg${isMe ? ' chat-msg--me' : ''}`}
              >
                <div className="chat-msg__meta">
                  <span className="chat-msg__name">{m.name}</span>
                  {timeStr && <span className="chat-msg__time">{timeStr}</span>}
                </div>
                <p className="chat-msg__text">{m.text}</p>
              </li>
            );
          })}
        </ol>
      )}

      {!user ? (
        <div className="banner banner--info" role="status">
          Log in or sign up above to join the fan chat.
        </div>
      ) : (
        <form className="chat-form" onSubmit={handleSubmit} noValidate>
          {sendError && (
            <p className="auth-error" role="alert">
              {sendError}
            </p>
          )}

          <div className="chat-input-header">
            <label htmlFor="chat-input">Your message</label>
            <span
              className={`char-counter${text.length >= MAX_CHAT_CHARS ? ' char-counter--limit' : ''}`}
            >
              {text.length}/{MAX_CHAT_CHARS}
            </span>
          </div>

          <div className="chat-input-row">
            <input
              id="chat-input"
              type="text"
              maxLength={MAX_CHAT_CHARS}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Say something about the match…"
              disabled={sending}
            />
            <button type="submit" className="btn-primary" disabled={sending}>
              {sending ? 'Sending…' : 'Send'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
