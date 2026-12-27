const TICKETS = [
  { path: '/match', stub: '01', title: 'Match', sub: 'Live pitch & feed', tone: 'red' },
  { path: '/predict', stub: '02', title: 'Predict', sub: 'Call the next over', tone: 'yellow' },
  { path: '/leaderboard', stub: '03', title: 'Leaderboard', sub: 'Top match fans', tone: 'blue' },
  { path: '/chat', stub: '04', title: 'Chat', sub: 'Fan stand talk', tone: 'green' },
  { path: '/ask', stub: '05', title: 'Ask', sub: 'Commentary box Q&A', tone: 'clay' },
  { path: '/scorecard', stub: '06', title: 'Scorecard', sub: 'Full scorebook', tone: 'cream' },
];

export default function HomePage({ match, connectionState, loading, error, retry, onNavigate }) {
  const handleLink = (path) => (e) => {
    e.preventDefault();
    onNavigate(path);
  };

  const runsText = match ? String(match.runs).padStart(2, '0') : '00';
  const wicketsText = match ? String(match.wickets) : '0';
  const oversText = match ? match.overs : '0.0';
  const crrText = match ? Number(match.runRate || 0).toFixed(2) : '0.00';

  return (
    <div className="home-ground">
      {/* SVG Stadium Artwork: Sky, Floodlights, Crowd Stand, Oval Ground, Boundary Rope, Pitch & Stumps */}
      <div className="stadium-stage">
        <svg
          className="stadium-svg"
          viewBox="0 0 960 440"
          preserveAspectRatio="xMidYMid slice"
          role="img"
          aria-label="Illustrated cricket stadium with stands, floodlights, oval turf, boundary rope, pitch, and stumps"
        >
          {/* Sky */}
          <rect x="0" y="0" width="960" height="230" className="st-sky" />

          {/* Sun (day) / Moon & Floodlight glow (night) */}
          <circle cx="845" cy="58" r="30" className="st-sun" />
          <g className="st-cloud">
            <ellipse cx="160" cy="64" rx="46" ry="16" className="st-cloud-shape" />
            <ellipse cx="195" cy="58" rx="34" ry="14" className="st-cloud-shape" />
            <ellipse cx="640" cy="52" rx="52" ry="15" className="st-cloud-shape" />
          </g>

          {/* Left & Right Floodlight Towers */}
          <g className="st-tower">
            <rect x="74" y="34" width="10" height="120" className="st-pole" />
            <rect x="52" y="20" width="54" height="22" rx="3" className="st-light-bank" />
            <circle cx="64" cy="31" r="4" className="st-lamp" />
            <circle cx="79" cy="31" r="4" className="st-lamp" />
            <circle cx="94" cy="31" r="4" className="st-lamp" />
            <polygon points="55,42 103,42 220,260 15,260" className="st-beam" />
          </g>

          <g className="st-tower">
            <rect x="876" y="34" width="10" height="120" className="st-pole" />
            <rect x="854" y="20" width="54" height="22" rx="3" className="st-light-bank" />
            <circle cx="866" cy="31" r="4" className="st-lamp" />
            <circle cx="881" cy="31" r="4" className="st-lamp" />
            <circle cx="896" cy="31" r="4" className="st-lamp" />
            <polygon points="857,42 905,42 945,260 740,260" className="st-beam" />
          </g>

          {/* Stadium Stand Roof & Crowd Tier */}
          <path d="M 30 148 Q 480 96 930 148 L 930 226 L 30 226 Z" className="st-stand-back" />
          <path d="M 48 164 Q 480 120 912 164 L 912 226 L 48 226 Z" className="st-stand-tier" />

          {/* Fluttering Flags on Stand Roof */}
          <g className="st-flag-group">
            <rect x="130" y="106" width="3" height="28" className="st-pole" />
            <polygon points="133,106 160,113 133,121" className="st-flag st-flag--red" />
            <rect x="240" y="96" width="3" height="28" className="st-pole" />
            <polygon points="243,96 270,103 243,111" className="st-flag st-flag--yellow" />
            <rect x="717" y="96" width="3" height="28" className="st-pole" />
            <polygon points="720,96 747,103 720,111" className="st-flag st-flag--blue" />
            <rect x="827" y="106" width="3" height="28" className="st-pole" />
            <polygon points="830,106 857,113 830,121" className="st-flag st-flag--yellow" />
          </g>

          {/* Animated Crowd Dots */}
          <g className="st-crowd">
            {[95, 130, 165, 200, 235, 270, 305, 655, 690, 725, 760, 795, 830, 865].map((cx, i) => (
              <g key={cx}>
                <circle
                  cx={cx}
                  cy={178 + (i % 2) * 5}
                  r="6"
                  className={i % 3 === 0 ? 'crowd-dot crowd-dot--yellow' : i % 3 === 1 ? 'crowd-dot crowd-dot--blue' : 'crowd-dot crowd-dot--red'}
                />
                <circle
                  cx={cx + 16}
                  cy={196 + (i % 2) * 4}
                  r="6"
                  className={i % 3 === 0 ? 'crowd-dot crowd-dot--cream' : i % 3 === 1 ? 'crowd-dot crowd-dot--yellow' : 'crowd-dot crowd-dot--blue'}
                />
              </g>
            ))}
          </g>

          {/* Outer Grass & Oval Ground */}
          <rect x="0" y="218" width="960" height="222" className="st-outfield" />
          <ellipse cx="480" cy="340" rx="430" ry="118" className="st-turf" />
          <ellipse cx="480" cy="340" rx="350" ry="96" className="st-turf-stripe" />
          <ellipse cx="480" cy="340" rx="250" ry="68" className="st-turf" />

          {/* Boundary Rope */}
          <ellipse cx="480" cy="340" rx="418" ry="110" className="st-rope" />

          {/* Center Clay Pitch */}
          <polygon points="445,274 515,274 532,406 428,406" className="st-pitch" />
          <line x1="438" y1="292" x2="522" y2="292" className="st-crease" />
          <line x1="432" y1="386" x2="528" y2="386" className="st-crease" />

          {/* Far & Near Stumps */}
          <g>
            <rect x="473" y="274" width="3" height="16" className="st-stump" />
            <rect x="479" y="274" width="3" height="16" className="st-stump" />
            <rect x="485" y="274" width="3" height="16" className="st-stump" />
          </g>
          <g>
            <rect x="471" y="366" width="4" height="22" className="st-stump" />
            <rect x="478" y="366" width="4" height="22" className="st-stump" />
            <rect x="485" y="366" width="4" height="22" className="st-stump" />
          </g>
        </svg>

        {/* Big Wooden Scoreboard Mounted in the Stand */}
        <section className="stand-scoreboard" aria-labelledby="home-board-title">
          <div className="stand-scoreboard__top">
            <span id="home-board-title" className="stand-board-label">
              {match ? `${match.teamHome} vs ${match.teamAway}` : 'INDIA vs AUSTRALIA'}
            </span>
            <span className={`live-pill live-pill--${connectionState}`} role="status" aria-live="polite">
              <span className="live-pill__dot" aria-hidden="true" />
              {connectionState === 'live' ? 'LIVE' : connectionState === 'reconnecting' ? 'SYNC' : 'INIT'}
            </span>
          </div>

          {loading ? (
            <p className="stand-board-msg">Warming up the scoreboard…</p>
          ) : error ? (
            <div className="stand-board-err" role="alert">
              <span>{error}</span>
              <button type="button" className="btn btn-yellow btn-xs" onClick={retry}>
                Retry
              </button>
            </div>
          ) : (
            <div className="stand-tiles-row">
              <div className="stand-team-flag">
                <span className="stand-batting-tag">
                  {match?.battingTeam || 'INDIA'} • INN {match?.currentInnings || 1}
                </span>
                <div className="flip-pair">
                  <span key={`r-${runsText}`} className="flip-tile flip-tile--lg">
                    {runsText}
                  </span>
                  <span className="flip-slash">/</span>
                  <span key={`w-${wicketsText}`} className="flip-tile flip-tile--lg">
                    {wicketsText}
                  </span>
                </div>
              </div>

              <div className="stand-meta-tiles">
                <div className="tile-group">
                  <span className="tile-caption">OVERS</span>
                  <span key={`o-${oversText}`} className="flip-tile flip-tile--sm">
                    {oversText}
                  </span>
                </div>
                <div className="tile-group">
                  <span className="tile-caption">CRR</span>
                  <span className="flip-tile flip-tile--sm">{crrText}</span>
                </div>
              </div>
            </div>
          )}

          {match?.currentInnings === 2 && match?.target && match?.status !== 'completed' && (
            <p className="stand-chase-note">
              Target {match.target} • Need {Math.max(0, match.target - match.runs)} off{' '}
              {Math.max(0, (match.oversLimit || 20) * 6 - (match.legalBalls || 0))} balls
            </p>
          )}
        </section>
      </div>

      {/* Perforated Coloured Ticket Stubs Navigation */}
      <nav className="ticket-rack" aria-label="Match sections">
        {TICKETS.map((t) => (
          <a
            key={t.path}
            href={t.path}
            className={`ticket-stub ticket-stub--${t.tone}`}
            onClick={handleLink(t.path)}
          >
            <span className="ticket-stub__code" aria-hidden="true">
              {t.stub}
            </span>
            <span className="ticket-stub__body">
              <strong className="ticket-stub__title">{t.title}</strong>
              <span className="ticket-stub__sub">{t.sub}</span>
            </span>
            <span className="ticket-stub__arrow" aria-hidden="true">
              &rarr;
            </span>
          </a>
        ))}
      </nav>
    </div>
  );
}
