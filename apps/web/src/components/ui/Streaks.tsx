const PATHS: Array<{ d: string; dur?: string }> = [
  { d: 'M-50 820 C 300 700, 600 520, 1250 80' },
  { d: 'M-50 840 C 320 720, 640 560, 1250 140', dur: '18s' },
  { d: 'M-50 860 C 340 760, 680 610, 1250 210', dur: '22s' },
  { d: 'M-50 880 C 360 800, 720 660, 1250 290', dur: '16s' },
  { d: 'M-50 900 C 380 840, 760 720, 1250 380', dur: '26s' },
];

/** Linhas de luz decorativas (uma por página: o id do gradiente é fixo). */
export function Streaks() {
  return (
    <svg
      className="cp-streaks"
      viewBox="0 0 1200 800"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="cp-streak-grad" x1="0" x2="1">
          <stop offset="0" stopColor="#8b7cf6" stopOpacity="0" />
          <stop offset=".7" stopColor="#8b7cf6" />
          <stop offset="1" stopColor="#c9c1ff" />
        </linearGradient>
      </defs>
      <g stroke="url(#cp-streak-grad)">
        {PATHS.map((p) => (
          <path key={p.d} d={p.d} style={p.dur ? { animationDuration: p.dur } : undefined} />
        ))}
      </g>
    </svg>
  );
}
