import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/client';

const SUGGESTED_QUESTIONS = [
  'What is the current score?',
  'Who is the top scorer?',
  'Who has taken the most wickets?',
  'What is the required target?',
  'How many fours and sixes so far?',
];

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export default function AskPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('');
  const [error, setError] = useState('');

  const recognitionRef = useRef(null);
  const gotResultRef = useRef(false);
  const hadErrorRef = useRef(false);
  const abortedByUserRef = useRef(false);

  const speechSupported = Boolean(getSpeechRecognitionCtor());

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        abortedByUserRef.current = true;
        try {
          recognitionRef.current.abort();
        } catch (_) {}
        recognitionRef.current = null;
      }
    };
  }, []);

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

  function handleVoiceInput() {
    const SpeechRecognitionCtor = getSpeechRecognitionCtor();
    if (!SpeechRecognitionCtor) return;

    if (listening && recognitionRef.current) {
      abortedByUserRef.current = true;
      setListening(false);
      setVoiceStatus('');
      try {
        recognitionRef.current.stop();
      } catch (_) {}
      return;
    }

    setError('');
    setVoiceStatus('');
    gotResultRef.current = false;
    hadErrorRef.current = false;
    abortedByUserRef.current = false;

    const recognition = new SpeechRecognitionCtor();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;
    recognitionRef.current = recognition;

    recognition.onstart = () => {
      setListening(true);
      setVoiceStatus('Listening...');
    };

    recognition.onresult = (event) => {
      const transcript = event?.results?.[0]?.[0]?.transcript?.trim() || '';
      if (!transcript) {
        hadErrorRef.current = true;
        setError('No speech detected. Please speak clearly or type your question.');
        return;
      }
      gotResultRef.current = true;
      const clipped = transcript.slice(0, 200);
      setQuestion(clipped);
      setListening(false);
      setVoiceStatus('');
      askQuestion(clipped);
    };

    recognition.onerror = (event) => {
      hadErrorRef.current = true;
      setListening(false);
      setVoiceStatus('');
      const code = event?.error;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setError(
          'Microphone permission was denied. Allow mic access in browser settings or type your question.'
        );
      } else if (code === 'no-speech') {
        setError('No speech detected. Please try again or type your question.');
      } else if (code === 'audio-capture') {
        setError('No microphone detected on this device. You can type your question instead.');
      } else if (code !== 'aborted') {
        setError('Voice input failed. Please try again or type your question.');
      }
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
      setVoiceStatus('');
      if (!gotResultRef.current && !hadErrorRef.current && !abortedByUserRef.current) {
        setError('No speech detected. Please try again or type your question.');
      }
    };

    try {
      setListening(true);
      setVoiceStatus('Listening...');
      recognition.start();
    } catch (_) {
      recognitionRef.current = null;
      setListening(false);
      setVoiceStatus('');
      setError('Could not start voice input. Please type your question instead.');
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
                disabled={loading || listening}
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
            <div className="ask-composer-meta">
              {voiceStatus && (
                <span className="listening-badge" role="status" aria-live="polite">
                  <span className="listening-dot" aria-hidden="true" />
                  {voiceStatus}
                </span>
              )}
              <span className="char-counter">{question.length}/200</span>
            </div>
          </div>

          <div className="chat-input-row">
            <input
              id="ask-question-input"
              type="text"
              maxLength={200}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={
                listening
                  ? 'Listening...'
                  : 'e.g. Who is batting and what is the run rate?'
              }
              className="text-input"
            />
            {speechSupported && (
              <button
                type="button"
                className={`mic-btn${listening ? ' is-listening' : ''}`}
                aria-label={
                  listening
                    ? 'Stop voice input'
                    : 'Ask match question with voice'
                }
                aria-pressed={listening}
                disabled={loading}
                onClick={handleVoiceInput}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="9" y="2" width="6" height="12" rx="3" />
                  <path d="M5 10a7 7 0 0 0 14 0M12 19v3M8 22h8" />
                </svg>
                <span className="mic-btn__text">
                  {listening ? 'Listening...' : 'Mic'}
                </span>
              </button>
            )}
            <button
              type="submit"
              className="btn-primary"
              disabled={loading || listening || !question.trim()}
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
