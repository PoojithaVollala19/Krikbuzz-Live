import { useState } from 'react';
import { apiFetch } from '../api/client';

const MAX_QUESTION_CHARS = 200;

const SUGGESTED_QUESTIONS = [
  'What is the current score?',
  'Who is the top scorer?',
  'Who has the most wickets?',
  'What is the run rate?',
  'How many fours and sixes?',
  'Who will win?',
];

export default function AskPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [askedQuestion, setAskedQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submitQuestion(rawQ) {
    if (loading) return;
    const trimmed = rawQ.trim();
    if (!trimmed) {
      setError('Please enter a question (1 to 200 characters).');
      return;
    }
    if (trimmed.length > MAX_QUESTION_CHARS) {
      setError(`Question must be ${MAX_QUESTION_CHARS} characters or fewer.`);
      return;
    }

    setLoading(true);
    setError('');
    setQuestion(trimmed);

    try {
      const data = await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
        method: 'POST',
        body: { question: trimmed },
        token: null,
      });
      setAskedQuestion(trimmed);
      setAnswer(data.answer || '');
    } catch (err) {
      setError(err.message || 'Could not answer right now.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    submitQuestion(question);
  }

  return (
    <section className="card ask-card" aria-labelledby="ask-heading">
      <div className="feed-header">
        <h2 id="ask-heading" className="section-title">
          Ask the Match
        </h2>
        <span className="muted">Facts from live match data</span>
      </div>

      <div className="ask-chips" role="group" aria-label="Suggested questions">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            className="ask-chip"
            disabled={loading}
            onClick={() => submitQuestion(q)}
          >
            {q}
          </button>
        ))}
      </div>

      <form className="chat-form" onSubmit={handleSubmit} noValidate>
        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}

        <div className="chat-input-header">
          <label htmlFor="ask-input">Ask a question</label>
          <span
            className={`char-counter${question.length >= MAX_QUESTION_CHARS ? ' char-counter--limit' : ''}`}
          >
            {question.length}/{MAX_QUESTION_CHARS}
          </span>
        </div>

        <div className="chat-input-row">
          <input
            id="ask-input"
            type="text"
            maxLength={MAX_QUESTION_CHARS}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. How many runs did Virat Kohli score?"
            disabled={loading}
          />
          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? 'Asking…' : 'Ask'}
          </button>
        </div>
      </form>

      {loading && (
        <div className="ask-status" role="status" aria-live="polite">
          Checking match records…
        </div>
      )}

      {!loading && answer && (
        <div className="ask-answer" role="region" aria-label="Answer">
          <p className="ask-answer__q">{askedQuestion}</p>
          <p className="ask-answer__a">{answer}</p>
        </div>
      )}
    </section>
  );
}
