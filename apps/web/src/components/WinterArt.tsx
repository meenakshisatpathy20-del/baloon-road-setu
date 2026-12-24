/** Flat winter vectors used around the product (never on the driving screen). */

export function SnowHills({ height = 120 }: { height?: number }) {
  return (
    <svg className="hills" viewBox="0 0 1440 160" preserveAspectRatio="none" height={height} width="100%" aria-hidden="true">
      <path d="M0 110 C 180 60 300 70 460 100 S 760 140 920 90 S 1240 60 1440 100 V160 H0Z" fill="#e3edf8" />
      <path d="M0 130 C 220 100 380 120 560 128 S 900 110 1080 124 S 1320 140 1440 126 V160 H0Z" fill="#f3f8fd" />
      {[90, 210, 1180, 1300, 1370].map((x, i) => (
        <Pine key={x} x={x} y={i < 2 ? 112 : 116} s={i % 2 ? 0.8 : 1} />
      ))}
    </svg>
  );
}

function Pine({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <rect x="-2" y="-4" width="4" height="10" fill="#8a6a4a" />
      <path d="M0 -46 L16 -16 H-16Z" fill="#2f6b4f" />
      <path d="M0 -34 L20 -2 H-20Z" fill="#2f6b4f" />
      <path d="M0 -46 L7 -33 Q0 -30 -7 -33Z" fill="#fff" />
      <path d="M-14 -16 Q-6 -20 0 -17 Q8 -21 14 -16 L11 -21 H-11Z" fill="#fff" opacity=".9" />
    </g>
  );
}

export function Snowflake({ size = 22, color = "#2563EB" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="-12 -12 24 24" aria-hidden="true" className="flake-spin">
      <g stroke={color} strokeWidth="1.6" strokeLinecap="round" fill="none">
        {[0, 60, 120].map((r) => (
          <g key={r} transform={`rotate(${r})`}>
            <path d="M0 -10 V10 M-3 -7 L0 -4 L3 -7 M-3 7 L0 4 L3 7" />
          </g>
        ))}
      </g>
    </svg>
  );
}

/** Small illustrations for the four screens. */
export function ScreenArt({ kind }: { kind: "control" | "cab" | "reporter" | "feed" }) {
  const common = { width: 64, height: 48, viewBox: "0 0 64 48", "aria-hidden": true } as const;
  if (kind === "control")
    return (
      <svg {...common}>
        <rect x="2" y="6" width="60" height="36" rx="5" fill="#E8F1FB" stroke="#0B3D91" strokeWidth="1.5" />
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <rect key={i} x={7 + i * 7.5} y="18" width="6" height="10" rx="1.5" fill={i === 4 ? "#D92D20" : i === 3 ? "#F2B705" : "#15803D"} />
        ))}
        <path d="M8 36 H56" stroke="#5B6B82" strokeWidth="1" strokeDasharray="2 2" />
        <path d="M18 6 q4 -5 8 0 M40 6 q4 -5 8 0" stroke="#fff" strokeWidth="3" fill="none" />
      </svg>
    );
  if (kind === "cab")
    return (
      <svg {...common}>
        <rect x="18" y="2" width="28" height="44" rx="6" fill="#fff" stroke="#0B3D91" strokeWidth="1.5" />
        <rect x="21" y="8" width="22" height="28" rx="4" fill="#D92D20" />
        <path d="M32 14 L39 28 H25Z" fill="#fff" />
        <rect x="31" y="19" width="2" height="5" fill="#D92D20" />
        <circle cx="32" cy="41" r="2" fill="#0B3D91" />
      </svg>
    );
  if (kind === "reporter")
    return (
      <svg {...common}>
        <rect x="18" y="2" width="28" height="44" rx="6" fill="#fff" stroke="#0B3D91" strokeWidth="1.5" />
        <rect x="21" y="8" width="22" height="7" rx="2" fill="#E8F1FB" stroke="#0B3D91" />
        <rect x="21" y="18" width="22" height="7" rx="2" fill="#fff" stroke="#D92D20" />
        <rect x="21" y="28" width="22" height="7" rx="2" fill="#fff" stroke="#15803D" />
      </svg>
    );
  return (
    <svg {...common}>
      <rect x="4" y="6" width="56" height="36" rx="5" fill="#fff" stroke="#0B3D91" strokeWidth="1.5" />
      <path d="M10 16 H40 M10 24 H52 M10 32 H34" stroke="#5B6B82" strokeWidth="2" strokeLinecap="round" />
      <text x="44" y="19" fontSize="9" fontWeight="700" fill="#0B3D91">{"{ }"}</text>
    </svg>
  );
}
