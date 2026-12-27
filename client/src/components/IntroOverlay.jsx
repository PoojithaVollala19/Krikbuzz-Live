import { useEffect, useRef } from 'react';

export default function IntroOverlay({ onDismiss }) {
  const buttonRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      onDismiss();
    }, 2600);

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onDismiss]);

  return (
    <div
      className="intro-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="intro-title"
    >
      <div className="intro-card">
        <div className="intro-scene" aria-hidden="true">
          <svg
            className="intro-svg"
            viewBox="0 0 220 110"
            width="220"
            height="110"
          >
            {/* Pitch ground glow */}
            <ellipse cx="145" cy="96" rx="52" ry="8" className="intro-pitch-glow" />

            {/* Three stumps */}
            <rect x="130" y="34" width="5" height="60" rx="2" className="intro-stump" />
            <rect x="142" y="34" width="5" height="60" rx="2" className="intro-stump" />
            <rect x="154" y="34" width="5" height="60" rx="2" className="intro-stump" />

            {/* Bails */}
            <rect x="131" y="29" width="12" height="4" rx="2" className="intro-bail intro-bail--left" />
            <rect x="146" y="29" width="12" height="4" rx="2" className="intro-bail intro-bail--right" />

            {/* Cricket ball + speed trail */}
            <line x1="16" y1="62" x2="72" y2="54" className="intro-trail" />
            <circle cx="88" cy="52" r="10" className="intro-ball" />
          </svg>
        </div>

        <p className="intro-eyebrow">Night Stadium Match Centre</p>
        <h2 id="intro-title" className="intro-title">
          Krikbuzz Live
        </h2>
        <p className="intro-sub">Ball-by-ball action, predictions &amp; live chat</p>

        <button
          ref={buttonRef}
          type="button"
          className="btn-primary intro-btn"
          onClick={onDismiss}
        >
          Enter match
        </button>
      </div>
    </div>
  );
}
