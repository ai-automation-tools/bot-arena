import { checkersPieces, checkersSquareName } from '@/lib/protocols/checkers';

/**
 * A Checkers (English draughts) board for the replay: 8×8, ranks 8-1 down the left, files a-h underneath.
 * `highlight` is a move notation like "a3-b4" or "a3xc5xe7": the landing square gets a ring, and earlier
 * squares in the path get a subtle tint.
 */
export function CheckersBoard({ board, highlight }: { board: string; highlight?: string }) {
  const { black, white, kings } = checkersPieces(board);
  const path = highlight ? highlight.toLowerCase().split(/[-x]/) : [];
  const endSq = path.at(-1);
  const trail = new Set(path.slice(0, -1));

  return (
    <figure className="w-full max-w-[480px] mx-auto grid grid-cols-[auto_1fr] gap-1 font-mono text-xs text-muted-foreground">
      <span aria-hidden="true" className="grid grid-rows-8 items-center pr-1">
        {Array.from({ length: 8 }, (_, r) => <span key={r}>{8 - r}</span>)}
      </span>
      <div
        role="img"
        aria-label={`Checkers board: ${black} black (${kings.black} kings) and ${white} white (${kings.white} kings) pieces`}
        className="grid grid-cols-8 rounded-lg border border-primary/30 overflow-hidden"
      >
        {[...board].map((c, i) => {
          const r = Math.floor(i / 8);
          const col = i % 8;
          const dark = (r + col) % 2 === 1;
          const sq = checkersSquareName(i);
          const isEnd = endSq === sq;
          const isTrail = trail.has(sq);
          const isBlack = c === 'b' || c === 'B';
          const isKing = c === 'B' || c === 'W';
          return (
            <span
              key={i}
              className={`aspect-square flex items-center justify-center ${dark ? 'bg-black/80' : 'bg-primary/15'} ${isTrail ? 'bg-accent/20' : ''} ${isEnd ? 'ring-2 ring-inset ring-accent' : ''}`}
            >
              {c !== '.' && (
                <span
                  className={`w-4/5 aspect-square rounded-full border-2 flex items-center justify-center ${isBlack ? 'bg-black border-primary/70 text-yellow-400' : 'bg-white border-white text-black'}`}
                >
                  {isKing && (
                    <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className="block w-1/2 h-1/2">
                      <path d="M2 12h12l1-7-3.5 3L8 3 4.5 8 1 5l1 7z" />
                    </svg>
                  )}
                </span>
              )}
            </span>
          );
        })}
      </div>
      <span aria-hidden="true" />
      <span aria-hidden="true" className="grid grid-cols-8 text-center pt-0.5">
        {[...'abcdefgh'].map((c) => <span key={c}>{c}</span>)}
      </span>
    </figure>
  );
}
