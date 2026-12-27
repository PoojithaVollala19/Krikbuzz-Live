import { useEffect } from 'react';

export default function CinematicIntro({ onEnter, onSkip }) {
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onSkip]);

  return (
    <div
      className="cine-intro"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cine-intro-title"
    >
      {/* Floodlight beams */}
      <div className="cine-floodlights" aria-hidden="true">
        <div className="cine-beam cine-beam--left" />
        <div className="cine-beam cine-beam--right" />
      </div>

      <div className="cine-stage">
        <svg
          className="cine-svg"
          viewBox="0 0 360 170"
          width="360"
          height="170"
          aria-hidden="true"
        >
          {/* Stadium horizon & turf */}
          <path d="M 10 132 Q 180 96 350 132" className="cine-horizon" />
          <ellipse cx="180" cy="144" rx="150" ry="22" className="cine-turf" />

          {/* Floodlight towers */}
          <rect x="44" y="28" width="5" height="82" className="cine-tower" />
          <rect x="33" y="20" width="27" height="12" rx="2" className="cine-lamp-head" />
          <circle cx="40" cy="26" r="2.2" className="cine-bulb" />
          <circle cx="46.5" cy="26" r="2.2" className="cine-bulb" />
          <circle cx="53" cy="26" r="2.2" className="cine-bulb" />

          <rect x="311" y="28" width="5" height="82" className="cine-tower" />
          <rect x="300" y="20" width="27" height="12" rx="2" className="cine-lamp-head" />
          <circle cx="307" cy="26" r="2.2" className="cine-bulb" />
          <circle cx="313.5" cy="26" r="2.2" className="cine-bulb" />
          <circle cx="320" cy="26" r="2.2" className="cine-bulb" />

          {/* Stumps at crease */}
          <rect x="242" y="96" width="4" height="44" rx="1" className="cine-stump" />
          <rect x="252" y="96" width="4" height="44" rx="1" className="cine-stump" />
          <rect x="262" y="96" width="4" height="44" rx="1" className="cine-stump" />
          <rect x="242" y="92" width="11" height="3" rx="1" className="cine-bail" />
          <rect x="255" y="92" width="11" height="3" rx="1" className="cine-bail" />

          {/* Animated cricket ball arc */}
          <path d="M 62 108 Q 145 52 232 104" className="cine-arc" />
          <g className="cine-ball-wrap">
            <circle cx="0" cy="0" r="10" className="cine-ball" />
            <path d="M -6 -3 Q 0 0 -6 3 M 6 -3 Q 0 0 6 3" className="cine-ball-seam" />
          </g>
        </svg>

        <div className="cine-brand-block">
          <div className="cine-kicker">BROADCAST MATCH CENTRE</div>
          <h1 id="cine-intro-title" className="cine-logo">
            KRIKBUZZ <span className="cine-logo-accent">LIVE</span>
          </h1>
          <p className="cine-tagline">EVERY BALL. EVERY MOMENT. LIVE.</p>
        </div>

        <div className="cine-actions">
          <button type="button" className="btn btn-lime cine-enter" onClick={onEnter}>
            Enter the Stadium
          </button>
          <button type="button" className="btn btn-ghost-dark cine-skip" onClick={onSkip}>
            Skip intro
          </button>
        </div>
      </div>
    </div>
  );
}
