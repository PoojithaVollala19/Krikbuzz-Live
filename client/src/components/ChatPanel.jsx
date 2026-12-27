import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/client';

const MAX_CHARS = 300;

function formatTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function ChatPanel({
  matchId,
  messages,
  chatError,
  onReloadChat,
  user,
  loadingMatch,
  onNavigate,
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const listRef = useRef(null);
  const isAtBottomRef = useRef(true);

  function handleScroll() {
    const el = listRef.current;
    if (!el) return;
    isAtBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  }

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (isAtBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setSendError('');
    setSending(true);
    try {
      await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
        method: 'POST',
        body: { text: trimmed },
      });
      setText('');
      isAtBottomRef.current = true;
    } catch (err) {
      setSendError(err.message || 'Could not send message.');
    } finally {
      setSending(false);
    }
  }

  const remaining = MAX_CHARS - text.length;

  return (
    <section className="page-shell page-enter" aria-labelledby="chat-heading">
      <header className="page-header-row">
        <div>
          <p className="eyebrow">Live Matchday Community · Moderated</p>
          <h2 id="chat-heading" className="page-title">
            Fan Zone Chat
          </h2>
        </div>
        <span className="panel-meta">{messages.length} recent messages</span>
      </header>

      <div className="broadcast-panel chat-studio">
        {loadingMatch ? (
          <div className="skeleton-list" aria-busy="true">
            <div className="skeleton-row" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        ) : chatError ? (
          <div className="state-banner state-banner--error" role="alert">
            <p>{chatError}</p>
            <button type="button" className="btn-primary" onClick={onReloadChat}>
              Retry
            </button>
          </div>
        ) : (
          <div
            ref={listRef}
            onScroll={handleScroll}
            className="chat-thread"
            aria-live="polite"
            aria-label="Fan messages"
          >
            {messages.length === 0 ? (
              <div className="state-banner">
                <p>The stand is quiet so far. Start the conversation below.</p>
              </div>
            ) : (
              messages.map((m) => {
                const isOwn = user && m.name === user.name;
                return (
                  <article
                    key={m.id}
                    className={`chat-bubble${isOwn ? ' chat-bubble--own' : ''}`}
                  >
                    <div className="chat-bubble__head">
                      <strong className="chat-author">{m.name}</strong>
                      <span className="chat-time">{formatTime(m.createdAt)}</span>
                    </div>
                    <p className="chat-text">{m.text}</p>
                  </article>
                );
              })
            )}
          </div>
        )}

        <div className="chat-composer-wrap">
          {!user ? (
            <div className="state-banner">
              <p>Sign in as a fan to post in the live match chat.</p>
              <a
                href="/profile"
                className="btn-primary"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate?.('/profile');
                }}
              >
                Sign In to Chat
              </a>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="chat-composer">
              <div className="chat-input-header">
                <label htmlFor="chat-message-input" className="composer-label">
                  Message the stand
                </label>
                <span
                  className={`char-counter${remaining < 30 ? ' is-low' : ''}`}
                  aria-live="polite"
                >
                  {text.length}/{MAX_CHARS}
                </span>
              </div>

              <div className="chat-input-row">
                <input
                  id="chat-message-input"
                  type="text"
                  maxLength={MAX_CHARS}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Share your reaction to that delivery..."
                  className="text-input"
                />
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={sending || !text.trim()}
                >
                  {sending ? 'Sending...' : 'Send'}
                </button>
              </div>

              {sendError && (
                <p className="error-text" role="alert">
                  {sendError}
                </p>
              )}
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
