/** Large cab symbols. Red is a hazard triangle (not a stop sign: drivers must not stop in the lane). */
export function SignalIcon({ state, maxKmh }: { state: string; maxKmh?: number | null }) {
  switch (state) {
    case "danger":
      return (
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <path d="M60 8 L114 106 H6Z" fill="#fff" stroke="#fff" strokeWidth="6" strokeLinejoin="round" />
          <path d="M60 22 L102 98 H18Z" fill="#D92D20" />
          {/* a stopped truck */}
          <rect x="34" y="66" width="34" height="18" rx="2" fill="#fff" />
          <path d="M68 70 H80 L86 78 V84 H68Z" fill="#fff" />
          <circle cx="44" cy="88" r="5" fill="#fff" stroke="#D92D20" strokeWidth="2" />
          <circle cx="78" cy="88" r="5" fill="#fff" stroke="#D92D20" strokeWidth="2" />
          <rect x="56" y="38" width="8" height="20" rx="3" fill="#fff" />
        </svg>
      );
    case "slow":
      return (
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="54" fill="#fff" />
          <circle cx="60" cy="60" r="48" fill="#fff" stroke="#D92D20" strokeWidth="12" />
          <text x="60" y="76" textAnchor="middle" fontSize={maxKmh && maxKmh >= 100 ? 38 : 46} fontWeight="800" fill="#0F172A" fontFamily="Noto Sans, sans-serif">
            {maxKmh ?? "!"}
          </text>
        </svg>
      );
    case "clear":
      return (
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="52" fill="rgba(255,255,255,.18)" stroke="#fff" strokeWidth="6" />
          <path d="M36 62 L53 79 L86 44" fill="none" stroke="#fff" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "hold":
      return (
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="52" fill="rgba(255,255,255,.15)" stroke="#fff" strokeWidth="6" />
          {/* convoy: three vehicles in a line behind a lead */}
          {[30, 52, 74].map((y, i) => (
            <rect key={y} x="46" y={y - 8} width="28" height="14" rx="4" fill="#fff" opacity={1 - i * 0.25} />
          ))}
          <path d="M60 14 L68 26 H52Z" fill="#fff" />
        </svg>
      );
    case "tail":
      return (
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <rect x="18" y="30" width="84" height="56" rx="10" fill="#5a3d00" />
          <rect x="26" y="40" width="22" height="14" rx="4" fill="#D92D20" className="blink" />
          <rect x="72" y="40" width="22" height="14" rx="4" fill="#D92D20" className="blink" />
          <rect x="44" y="66" width="32" height="10" rx="2" fill="#fff4d1" />
          <rect x="26" y="88" width="16" height="10" rx="3" fill="#5a3d00" />
          <rect x="78" y="88" width="16" height="10" rx="3" fill="#5a3d00" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="50" fill="none" stroke="currentColor" strokeWidth="6" strokeDasharray="10 8" />
          {/* No live report: a dashed sign. With fog watch on it still carries the cautious number. */}
          <text x="60" y={maxKmh ? 76 : 78} textAnchor="middle" fontSize={maxKmh ? 44 : 54} fontWeight="800" fill="currentColor" fontFamily="Noto Sans, sans-serif">
            {maxKmh ?? "?"}
          </text>
        </svg>
      );
  }
}
