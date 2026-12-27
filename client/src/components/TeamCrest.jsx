function getTeamPalette(name = '') {
  const lower = name.toLowerCase();
  if (lower.includes('india')) {
    return { code: 'IND', bg: '#1D4ED8', rim: '#F97316', ink: '#FFFFFF' };
  }
  if (lower.includes('australia')) {
    return { code: 'AUS', bg: '#15803D', rim: '#FACC15', ink: '#FFFFFF' };
  }
  const code = name.slice(0, 3).toUpperCase() || 'TM';
  return { code, bg: '#1E293B', rim: '#84CC16', ink: '#FFFFFF' };
}

export default function TeamCrest({ team, size = 34 }) {
  const p = getTeamPalette(team);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      className="team-crest"
      aria-hidden="true"
    >
      <path
        d="M20 3 L35 9 V20 C35 29 28 35 20 38 C12 35 5 29 5 20 V9 Z"
        fill={p.bg}
        stroke={p.rim}
        strokeWidth="2.5"
      />
      <text
        x="20"
        y="24"
        textAnchor="middle"
        fill={p.ink}
        fontSize="10.5"
        fontWeight="800"
        fontFamily="system-ui, sans-serif"
      >
        {p.code}
      </text>
    </svg>
  );
}
