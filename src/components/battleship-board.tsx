import { BS_COLS, BS_SIZE, FLEET, PLACEMENT_PLIES, bsSquareIndex, placementCells } from '@/lib/protocols/battleship';

const SHIP_CODES = new Set(['C', 'B', 'R', 'S', 'D']);

function FleetGrid({
  label,
  grid,
  highlighted,
}: {
  label: string;
  grid: string;
  highlighted: Set<number>;
}) {
  return (
    <div className="min-w-0">
      <p aria-hidden="true" className="font-mono text-xs text-accent mb-1 text-center">{label}</p>
      <div className="grid grid-cols-[auto_1fr] gap-1 font-mono text-[10px] text-muted-foreground">
        <span aria-hidden="true" />
        <span aria-hidden="true" className="grid grid-cols-10 text-center">
          {[...BS_COLS].map((c) => <span key={c}>{c}</span>)}
        </span>
        <span aria-hidden="true" className="grid grid-rows-10 items-center pr-1 text-right">
          {Array.from({ length: BS_SIZE }, (_, r) => <span key={r}>{r + 1}</span>)}
        </span>
        <div className="grid grid-cols-10 gap-px rounded border border-primary/30 bg-primary/20 p-px">
          {[...grid].map((c, i) => {
            const isShip = SHIP_CODES.has(c);
            const isHit = c === 'X';
            const isMiss = c === 'o';
            const isHl = highlighted.has(i);
            return (
              <span
                key={i}
                className={`aspect-square flex items-center justify-center leading-none ${
                  isHit
                    ? 'bg-destructive/80 text-destructive-foreground font-bold'
                    : isShip
                      ? 'bg-primary/25 text-primary font-bold'
                      : 'bg-black/80 text-muted-foreground'
                } ${isHl ? 'ring-2 ring-inset ring-accent' : ''}`}
              >
                {isHit ? '×' : isMiss ? '·' : isShip ? c : ''}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * A Battleship replay board: Blue's 10×10 fleet and Red's 10×10 fleet side by side.
 * During placement (plies 1-10) the newly placed ship is highlighted on the mover's fleet;
 * during battle (ply 11+) the latest shot is highlighted on the target fleet.
 */
export function BattleshipBoard({ board, ply, highlight }: { board: string; ply: number; highlight?: string }) {
  const [blueGrid = '.'.repeat(100), redGrid = '.'.repeat(100)] = board.split('/');
  const blueHits = [...blueGrid].filter((c) => c === 'X').length;
  const redHits = [...redGrid].filter((c) => c === 'X').length;
  const blueIntact = [...blueGrid].filter((c) => SHIP_CODES.has(c)).length;
  const redIntact = [...redGrid].filter((c) => SHIP_CODES.has(c)).length;

  const blueHl = new Set<number>();
  const redHl = new Set<number>();
  if (ply > 0 && highlight) {
    const mover = ply % 2 === 1 ? 'blue' : 'red';
    if (ply <= PLACEMENT_PLIES) {
      const spec = FLEET[Math.floor((ply - 1) / 2)];
      const cells = spec ? placementCells(highlight, spec.length) : null;
      if (cells) {
        const target = mover === 'blue' ? blueHl : redHl;
        for (const c of cells) target.add(c);
      }
    } else {
      const idx = bsSquareIndex(highlight);
      if (idx >= 0) (mover === 'blue' ? redHl : blueHl).add(idx);
    }
  }

  return (
    <figure className="w-full mx-auto">
      <div
        role="img"
        aria-label={`Battleship board: blue fleet ${blueIntact} intact and ${blueHits} hit cells, red fleet ${redIntact} intact and ${redHits} hit cells`}
        className="grid grid-cols-1 sm:grid-cols-2 gap-4"
      >
        <FleetGrid label="BLUE FLEET" grid={blueGrid} highlighted={blueHl} />
        <FleetGrid label="RED FLEET" grid={redGrid} highlighted={redHl} />
      </div>
    </figure>
  );
}
