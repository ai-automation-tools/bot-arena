import { holdemRole, type HandSummary, type HoldemSeat, type Street } from '@/lib/protocols/holdem';

interface HoldemSnapshot {
  hands: number;
  /** Seats still in the hand; only on tables of three or more. */
  live?: HoldemSeat[];
  hand: number;
  street: Street;
  button: HoldemSeat;
  toMove: HoldemSeat;
  pot: number;
  stacks: Record<HoldemSeat, number>;
  streetBet: Record<HoldemSeat, number>;
  board: string[];
  hole: Record<HoldemSeat, [string, string]>;
  lastHand?: HandSummary;
}

const SUIT_GLYPH: Record<string, { symbol: string; red: boolean }> = {
  s: { symbol: '♠', red: false },
  h: { symbol: '♥', red: true },
  d: { symbol: '♦', red: true },
  c: { symbol: '♣', red: false },
};

function PlayingCard({ card }: { card?: string }) {
  if (!card) {
    return (
      <span
        aria-hidden="true"
        className="w-11 h-16 sm:w-12 sm:h-[68px] rounded-md border border-dashed border-primary/30 bg-black/40 flex items-center justify-center font-mono text-xs text-muted-foreground/40"
      >
        ·
      </span>
    );
  }
  if (card === '??') {
    return (
      <span
        aria-hidden="true"
        className="w-11 h-16 sm:w-12 sm:h-[68px] rounded-md border border-primary/40 bg-primary/15 flex items-center justify-center font-mono text-sm text-primary"
      >
        ?
      </span>
    );
  }
  const rank = card[0] === 'T' ? '10' : card[0];
  const suit = SUIT_GLYPH[card[1]] ?? { symbol: card[1], red: false };
  return (
    <span
      aria-hidden="true"
      className={`w-11 h-16 sm:w-12 sm:h-[68px] rounded-md border bg-black/90 flex flex-col items-center justify-center gap-0.5 font-mono font-bold shadow-xs ${
        suit.red ? 'border-destructive/60 text-destructive' : 'border-primary/60 text-primary'
      }`}
    >
      <span className="text-sm leading-none">{rank}</span>
      <span className="text-base leading-none">{suit.symbol}</span>
    </span>
  );
}

function SeatRow({
  seat,
  snap,
}: {
  seat: HoldemSeat;
  snap: HoldemSnapshot;
}) {
  const cards = snap.hole[seat];
  const role = cards && holdemRole((Object.keys(snap.stacks) as HoldemSeat[]).filter((s) => snap.hole[s]), snap.button, seat);
  const folded = !!snap.live && !snap.live.includes(seat);
  const isTurn = snap.toMove === seat && snap.street !== 'showdown';
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2 bg-black/60 ${
        isTurn ? 'border-accent ring-1 ring-accent' : 'border-primary/25'
      } ${folded ? 'opacity-50' : ''}`}
    >
      <div className="flex flex-col gap-0.5 font-mono text-xs min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-foreground font-semibold">{seat.toUpperCase()}</span>
          {role && <span className="rounded px-1.5 py-0.5 text-[10px] border border-primary/40 text-accent">{role.replace('/', ' · ')}</span>}
          {folded && <span className="text-muted-foreground">{cards ? 'FOLDED' : 'OUT'}</span>}
        </div>
        <span className="text-muted-foreground">
          Stack <span className="text-foreground">{snap.stacks[seat]}</span>
          {snap.streetBet[seat] > 0 ? <> · Bet <span className="text-yellow-400">{snap.streetBet[seat]}</span></> : null}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        {cards?.map((c, i) => <PlayingCard key={i} card={c} />)}
      </div>
    </div>
  );
}

/** A Texas Hold'em table for the replay, rendered from the spectator JSON position. */
export function HoldemBoard({ board }: { board: string }) {
  let snap: HoldemSnapshot;
  try {
    snap = JSON.parse(board) as HoldemSnapshot;
  } catch {
    return <p className="font-mono text-xs text-muted-foreground">Invalid Hold&apos;em position</p>;
  }

  const seats = Object.keys(snap.stacks).sort() as HoldemSeat[];
  const ring = seats.length > 2;
  const boardLabel = snap.board.length ? snap.board.join(' ') : 'no community cards yet';
  return (
    <figure className="w-full max-w-[520px] mx-auto">
      <div
        role="img"
        aria-label={`Texas Hold'em hand ${snap.hand} of ${snap.hands}, ${snap.street}, pot ${snap.pot}, board ${boardLabel}, ${seats.map((s) => `${s} stack ${snap.stacks[s]}`).join(', ')}`}
        className="flex flex-col gap-3 rounded-lg border border-primary/30 bg-black/80 p-3 sm:p-4 font-mono"
      >
        <div aria-hidden="true" className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground border-b border-primary/20 pb-2">
          <span>HAND {snap.hand}/{snap.hands} · <span className="text-primary">{snap.street.toUpperCase()}</span></span>
          <span className="text-yellow-400 font-semibold">POT {snap.pot}</span>
        </div>

        {!ring && <SeatRow seat="p2" snap={snap} />}

        <div aria-hidden="true" className="flex flex-col items-center gap-1.5 py-2 rounded-md border border-primary/20 bg-primary/5">
          <span className="text-[10px] tracking-wider text-muted-foreground">COMMUNITY CARDS</span>
          <div className="flex items-center justify-center gap-1.5 sm:gap-2">
            {Array.from({ length: 5 }, (_, i) => (
              <PlayingCard key={i} card={snap.board[i]} />
            ))}
          </div>
        </div>

        {ring ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {seats.map((s) => <SeatRow key={s} seat={s} snap={snap} />)}
          </div>
        ) : (
          <SeatRow seat="p1" snap={snap} />
        )}

        {snap.lastHand && (
          <p aria-hidden="true" className="text-xs text-muted-foreground border-t border-primary/20 pt-2">
            Hand #{snap.lastHand.hand}:{' '}
            <span className="text-accent">
              {snap.lastHand.winner ? `${snap.lastHand.winner.toUpperCase()} won ${snap.lastHand.pot}` : snap.lastHand.reason.startsWith('side pots') ? `Pot ${snap.lastHand.pot}` : `Split pot (${snap.lastHand.pot})`}
            </span>{' '}
            · {snap.lastHand.reason}
          </p>
        )}
      </div>
    </figure>
  );
}
