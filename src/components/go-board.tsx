import { GO_COLS, GO_SIZE, goPointIndex, goScore } from '@/lib/protocols/go';

const STAR_POINTS = [
  [2, 2], [6, 2], [4, 4], [2, 6], [6, 6],
] as const;

/**
 * A 9×9 Go goban for the replay, rendered as an inline SVG. Intersections run a-h, j left to right
 * and 9-1 top to bottom; `highlight` is the last played intersection like "e5" (or "pass").
 */
export function GoBoard({ board, highlight }: { board: string; highlight?: string }) {
  const blacks = [...board].filter((c) => c === 'B').length;
  const whites = [...board].filter((c) => c === 'W').length;
  const score = goScore(board);
  const lastIdx = highlight && highlight !== 'pass' ? goPointIndex(highlight.toLowerCase()) : -1;

  const pad = 36;
  const step = 30;
  const span = (GO_SIZE - 1) * step; // 240
  const size = pad * 2 + span; // 312

  return (
    <figure className="w-full max-w-[480px] mx-auto">
      <svg
        role="img"
        aria-label={`9 by 9 Go board: ${blacks} black and ${whites} white stones, area score black ${score.black} to white ${score.white}`}
        viewBox={`0 0 ${size} ${size}`}
        className="block w-full h-auto rounded-lg border border-primary/30 bg-black/80 font-mono"
      >
        {/* Coordinate labels */}
        <g aria-hidden="true" className="fill-muted-foreground text-[11px]" textAnchor="middle" dominantBaseline="central">
          {[...GO_COLS].map((col, c) => (
            <text key={col} x={pad + c * step} y={16}>{col}</text>
          ))}
          {Array.from({ length: GO_SIZE }, (_, r) => (
            <text key={r} x={15} y={pad + r * step}>{GO_SIZE - r}</text>
          ))}
        </g>

        {/* Grid lines */}
        <g aria-hidden="true" className="stroke-primary/40" strokeWidth={1}>
          {Array.from({ length: GO_SIZE }, (_, i) => (
            <g key={i}>
              <line x1={pad} y1={pad + i * step} x2={pad + span} y2={pad + i * step} />
              <line x1={pad + i * step} y1={pad} x2={pad + i * step} y2={pad + span} />
            </g>
          ))}
        </g>

        {/* Hoshi star points */}
        <g aria-hidden="true" className="fill-primary/60">
          {STAR_POINTS.map(([c, r]) => (
            <circle key={`${c}-${r}`} cx={pad + c * step} cy={pad + r * step} r={2.8} />
          ))}
        </g>

        {/* Stones */}
        {[...board].map((cell, i) => {
          if (cell === '.') return null;
          const r = Math.floor(i / GO_SIZE);
          const c = i % GO_SIZE;
          const cx = pad + c * step;
          const cy = pad + r * step;
          const isBlack = cell === 'B';
          const isLast = i === lastIdx;
          return (
            <g key={i}>
              <circle
                cx={cx}
                cy={cy}
                r={12.5}
                className={isBlack ? 'fill-black stroke-primary/70' : 'fill-white stroke-white'}
                strokeWidth={1.5}
              />
              {isLast && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={5}
                  data-testid="last-move-marker"
                  className="fill-none stroke-accent"
                  strokeWidth={2}
                />
              )}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
