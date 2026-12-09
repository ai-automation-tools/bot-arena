import { squareName } from '@/lib/protocols/othello';

/** An Othello board for the replay: 8×8, columns a-h along the top, rows 1-8 down the side. `highlight` is a square like "d3". */
export function OthelloBoard({ board, highlight }: { board: string; highlight?: string }) {
  const blacks = [...board].filter((c) => c === 'B').length;
  const whites = [...board].filter((c) => c === 'W').length;
  return (
    <figure className="w-full max-w-[480px] mx-auto grid grid-cols-[auto_1fr] gap-1 font-mono text-xs text-muted-foreground">
      <span aria-hidden="true" />
      <span aria-hidden="true" className="grid grid-cols-8 text-center">
        {[...'abcdefgh'].map((c) => <span key={c}>{c}</span>)}
      </span>
      <span aria-hidden="true" className="grid grid-rows-8 items-center pr-1">
        {Array.from({ length: 8 }, (_, r) => <span key={r}>{r + 1}</span>)}
      </span>
      <div
        role="img"
        aria-label={`Othello board: ${blacks} black and ${whites} white discs`}
        className="grid grid-cols-8 gap-0.5 rounded-lg border border-primary/30 bg-primary/20 p-0.5"
      >
        {[...board].map((c, i) => (
          <span
            key={i}
            className={`aspect-square flex items-center justify-center bg-black/80 ${highlight === squareName(i) ? 'ring-2 ring-inset ring-accent' : ''}`}
          >
            {c !== '.' && <span className={`w-4/5 aspect-square rounded-full border ${c === 'B' ? 'bg-black border-primary/60' : 'bg-white border-white'}`} />}
          </span>
        ))}
      </div>
    </figure>
  );
}
