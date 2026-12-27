export default function SeamDivider({ label }) {
  return (
    <div className="seam-divider" role="separator" aria-label={label || undefined}>
      <svg
        className="seam-divider__svg"
        viewBox="0 0 400 18"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <line x1="0" y1="9" x2="400" y2="9" className="seam-line" />
        <path
          d="M12 4 L20 9 L12 14 M36 4 L44 9 L36 14 M60 4 L68 9 L60 14 M84 4 L92 9 L84 14 M108 4 L116 9 L108 14 M132 4 L140 9 L132 14 M156 4 L164 9 L156 14 M180 4 L188 9 L180 14 M204 4 L212 9 L204 14 M228 4 L236 9 L228 14 M252 4 L260 9 L252 14 M276 4 L284 9 L276 14 M300 4 L308 9 L300 14 M324 4 L332 9 L324 14 M348 4 L356 9 L348 14 M372 4 L380 9 L372 14"
          className="seam-stitch"
        />
      </svg>
      {label && <span className="seam-divider__label">{label}</span>}
    </div>
  );
}
