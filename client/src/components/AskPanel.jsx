import { useState } from 'react';
import { apiFetch } from '../api/client';

const SUGGESTED_QUESTIONS = [
  "What is the current score?",
  "Who is the top scorer?",
  "Who has taken the most wickets?",
  "What is the required target?",
  "How many fours and sixes so far?",
];

export default function AskPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function askQuestion(qText) {
    const trimmed = qText.trim();
    if (!trimmed || loading) return;

    setError('');
    setLoading(true);
    try {
      const data = await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
        method: 'POST',
        body: { question: trimmed },
      });
      setHistory((prev) => [
        ...prev,
        { id: `${Date.now()}-${prev.length}`, q: trimmed, a: data.answer },
      ]);
      setQuestion('');
    } catch (err) {
      setError(err.message || 'Could not get an answer right now.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    askQuestion(question);
  }

  return (
    <section className="page-shell page-enter" aria-labelledby="ask-heading">
      <header className="page-header-row">
        <div>
          <p className="eyebrow">Data-Grounded Match Analyst</p>
          <h2 id="ask-heading" className="page-title">
            Ask Match AI
          </h2>
        </div>
        <span className="panel-meta">Live Loop Stats Only</span>
      </header>

      <div className="broadcast-panel ask-studio">
        <div className="ask-chips-section">
          <span className="composer-label">Suggested queries</span>
          <div className="ask-chips">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                className="chip-btn"
                disabled={loading}
                onClick={() => askQuestion(q)}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        <div className="ask-transcript" aria-live="polite">
          {history.length === 0 && !loading && (
            <div className="state-banner">
              <p>
                Ask about current score, run rate, target, top scorer, wickets, boundaries, or specific overs. Answers are computed strictly from live match deliveries.
              </p>
            </div>
          )}

          {history.map((item) => (
            <div key={item.id} className="ask-exchange">
              <div className="ask-bubble ask-bubble--user">
                <span className="ask-role">You</span>
                <p>{item.q}</p>
              </div>
              <div className="ask-bubble ask-bubble--ai">
                <span className="ask-role">Match Analyst</span>
                <p>{item.a}</p>
              </div>
            </div>
          ))}

          {loading && (
            <div className="ask-bubble ask-bubble--ai is-typing" role="status">
              <span className="ask-role">Match Analyst</span>
              <p className="typing-dots">
                Checking ball-by-ball records<span aria-hidden="true">...</span>
              </p>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="ask-composer">
          <div className="chat-input-header">
            <label htmlFor="ask-question-input" className="composer-label">
              Ask a match question
            </label>
            <span className="char-counter">{question.length}/200</span>
          </div>

          <div className="chat-input-row">
            <input
              id="ask-question-input"
              type="text"
              maxLength={200}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. Who is batting and what is the run rate?"
              className="text-input"
            />
            <button
              type="submit"
              className="btn-primary"
              disabled={loading || !question.trim()}
            >
              {loading ? 'Checking...' : 'Ask'}
            </button>
          </div>

          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
        </form>
      </div>
    </section>
  );
}
