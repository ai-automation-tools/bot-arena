import type { Bid, LiarsDiceSeat, RoundSummary } from '@/lib/protocols/liarsdice';

interface LiarsDiceSnapshot {
  round: number;
  toMove: LiarsDiceSeat;
  dice: Record<LiarsDiceSeat, number[]>;
  bid: Bid | null;
  lastRound?: RoundSummary;
  finished?: boolean;
}

/** Which of the nine cells of a die hold a pip, in reading order. */
const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

function Die({ value, counts, small }: { value: number; counts: boolean; small?: boolean }) {
  return (
    <span className={`grid grid-cols-3 place-items-center rounded-md border bg-black/90 ${small ? 'w-6 h-6 p-0.5' : 'w-11 h-11 sm:w-12 sm:h-12 p-1.5'} ${counts ? 'border-accent ring-1 ring-accent' : 'border-primary/60'}`}>
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className={`rounded-full ${small ? 'w-1 h-1' : 'w-2 h-2'} ${PIPS[value].includes(i) ? (counts ? 'bg-accent' : 'bg-primary') : ''}`} />
      ))}
    </span>
  );
}

const matches = (die: number, bid: Bid | null) => !!bid && (die === bid.face || die === 1);
const bidText = (b: Bid) => `${b.count}×${b.face}`;

/** A Liar's Dice table for the replay, from the spectator's position: both hands, the bid, and the last challenge. */
export function LiarsDiceBoard({ board }: { board: string }) {
  const snap = JSON.parse(board) as LiarsDiceSnapshot;
  const { bid, lastRound: last } = snap;

  const seatRow = (seat: LiarsDiceSeat) => (
    <div className={`flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2 bg-black/60 min-h-16 ${snap.toMove === seat && !snap.finished ? 'border-accent ring-1 ring-accent' : 'border-primary/25'}`}>
      <span className="text-xs text-muted-foreground"><span className="text-foreground font-semibold">{seat.toUpperCase()}</span> · {snap.dice[seat].length} left</span>
      <span className="flex flex-wrap gap-1.5">
        {snap.dice[seat].map((d, i) => <Die key={i} value={d} counts={matches(d, bid)} />)}
      </span>
    </div>
  );

  const label = [
    `Liar's Dice round ${snap.round}`,
    `p1 dice ${snap.dice.p1.join(' ') || 'none'}`,
    `p2 dice ${snap.dice.p2.join(' ') || 'none'}`,
    bid ? `${bid.by} bid ${bid.count} dice of face ${bid.face}` : 'no bid yet',
    ...(last ? [`last round ${last.challenger} called ${last.bid.count} of face ${last.bid.face}, there were ${last.actual}, ${last.loser} lost a die`] : []),
  ].join(', ');

  return (
    <figure className="w-full max-w-[520px] mx-auto">
      <div role="img" aria-label={label} className="rounded-lg border border-primary/30 bg-black/80 p-3 sm:p-4 font-mono">
        <div aria-hidden="true" className="flex flex-col gap-3">
          <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground border-b border-primary/20 pb-2">
            <span>ROUND {snap.round}</span>
            <span>ONES ARE WILD</span>
          </div>
          {seatRow('p2')}
          <div className="flex flex-col items-center gap-1 py-3 rounded-md border border-primary/20 bg-primary/5">
            <span className="text-[10px] tracking-wider text-muted-foreground">{bid ? `${bid.by.toUpperCase()} BIDS` : snap.finished ? 'MATCH OVER' : 'NO BID YET'}</span>
            <span className="text-2xl font-bold text-yellow-400">{bid ? bidText(bid) : '–'}</span>
          </div>
          {seatRow('p1')}
          {last && (
            <div className="flex flex-col gap-2 text-xs text-muted-foreground border-t border-primary/20 pt-2">
              <p>
                Round {last.round}: {last.challenger.toUpperCase()} called {last.bid.by.toUpperCase()}&apos;s {bidText(last.bid)}. There {last.actual === 1 ? 'was' : 'were'} {last.actual},{' '}
                <span className="text-accent">{last.loser.toUpperCase()} lost a die</span>
              </p>
              {(['p2', 'p1'] as const).map((seat) => (
                <div key={seat} className="flex items-center gap-1.5">
                  <span className="w-6">{seat.toUpperCase()}</span>
                  {last.dice[seat].map((d, i) => <Die key={i} value={d} counts={matches(d, last.bid)} small />)}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </figure>
  );
}
