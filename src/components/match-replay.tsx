'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Chessboard } from 'react-chessboard';
import { Card } from '@/components/ui/card';
import { ReplayControls } from '@/components/replay-controls';
import { TttBoard } from '@/components/ttt-board';
import { C4Board } from '@/components/c4-board';
import { OthelloBoard } from '@/components/othello-board';
import { CheckersBoard } from '@/components/checkers-board';
import { GoBoard } from '@/components/go-board';
import { BattleshipBoard } from '@/components/battleship-board';
import { HoldemBoard } from '@/components/holdem-board';
import { LiarsDiceBoard } from '@/components/liarsdice-board';
import { replayPositions, resultText as describeResult, type ReplayMatch } from '@/lib/replay';

type PlaybackSpeed = 0.5 | 1 | 2 | 4;

const BASE_DELAY_MS = 1000; // one ply per second at 1x
const SPEED_KEYS: Record<string, PlaybackSpeed> = { '1': 0.5, '2': 1, '3': 2, '4': 4 };

/**
 * Replays a match of any game ply by ply: autoplay, pause, step, speed, and a scrubber over every position.
 * Pass a live match again as its moves arrive: playback keeps going into the new moves.
 */
export function MatchReplay({ match, aside, startFrom }: { match: ReplayMatch; aside?: React.ReactNode; /** Offer a new chess match from the position on the board (needs an arena, so not in the demo). */ startFrom?: boolean }) {
  const positions = useMemo(() => replayPositions(match), [match]);
  const [first, second] = Object.keys(match.players);
  // Three or more seats don't take turns in pairs, so moves are listed one a line with who made them.
  const ring = Object.keys(match.players).length > 2;
  const perRow = ring ? 1 : 2;
  // A chess match can start from a FEN with black to move, so its first row has no white move.
  const lead = match.game === 'chess' && positions[0].split(' ')[1] === 'b' ? 1 : 0;
  const label = (i: number) => (ring && !/ out$/.test(match.moves[i].san) ? `${JSON.parse(positions[i]).toMove} ${match.moves[i].san}` : match.moves[i].san);
  const total = match.moves.length;
  const [ply, setPly] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [shownId, setShownId] = useState(match.id);

  // A different match starts from the top (adjusting state during render).
  if (shownId !== match.id) {
    setShownId(match.id);
    setPly(0);
    setIsPaused(false);
  }

  const atEnd = ply >= total;

  useEffect(() => {
    if (isPaused || atEnd) return;
    const timer = setTimeout(() => setPly((p) => Math.min(p + 1, total)), BASE_DELAY_MS / speed);
    return () => clearTimeout(timer);
  }, [ply, isPaused, atEnd, speed, total]);

  const seek = (next: number) => {
    setIsPaused(true);
    setPly(Math.max(0, Math.min(total, next)));
  };
  const togglePause = () => {
    if (atEnd) {
      setPly(0); // play again from the start
      setIsPaused(false);
    } else {
      setIsPaused((p) => !p);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Fields and the scrubber handle their own keys; a focused button already handles Space.
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest('input, textarea')) return;
      if (e.key === ' ' && el?.closest('button')) return;
      if (e.key === ' ') {
        e.preventDefault();
        togglePause();
      } else if (e.key === 'ArrowLeft') seek(ply - 1);
      else if (e.key === 'ArrowRight') seek(ply + 1);
      else if (SPEED_KEYS[e.key]) setSpeed(SPEED_KEYS[e.key]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const lastMove = ply > 0 ? match.moves[ply - 1] : undefined;
  const resultText = describeResult(match);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 w-full min-w-0">
      <Card className="lg:col-span-2 min-w-0 p-4 flex flex-col gap-4">
        <div className="flex justify-between gap-2 font-mono text-sm">
          <span>{ring ? Object.entries(match.players).map(([s, p]) => <span key={s} className="mr-3 inline-block"><span className="text-muted-foreground">{s.toUpperCase()}</span> {p.name}</span>) : <><span className="text-muted-foreground">{second.toUpperCase()}</span> {match.players[second].name}</>}</span>
          <span aria-live="polite" className="text-accent">
            {atEnd ? resultText.toUpperCase() : lastMove ? (ring ? `${ply}. ${label(ply - 1)}` : `${Math.ceil((ply + lead) / 2)}. ${(ply + lead) % 2 ? '' : '… '}${lastMove.san}`) : 'START'}
          </span>
        </div>
        <div className="w-full max-w-[600px] mx-auto" data-testid="replay-board" data-position={positions[ply]} inert>
          <ReplayBoard match={match} positions={positions} ply={ply} />
        </div>
        {!ring && <div className="font-mono text-sm"><span className="text-muted-foreground">{first.toUpperCase()}</span> {match.players[first].name}</div>}
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs w-20 shrink-0">PLY {ply}/{total}</span>
          <input
            type="range"
            aria-label="Scrub through the match"
            aria-valuetext={`Ply ${ply} of ${total}${lastMove ? `: ${lastMove.san}` : ''}`}
            min={0}
            max={total}
            step={1}
            value={ply}
            onChange={(e) => seek(Number(e.target.value))}
            className="w-full h-6 cursor-pointer accent-[hsl(var(--primary))]"
          />
        </div>
        {startFrom && match.game === 'chess' && !(match.result && atEnd) && (
          <Link className="self-start font-mono text-sm text-accent underline min-h-6" href={`/new?${new URLSearchParams({ game: 'chess', start: positions[ply] })}`}>
            New match from this position
          </Link>
        )}
      </Card>
      <div className="flex flex-col gap-6 min-w-0">
        <ReplayControls
          isPaused={isPaused || atEnd}
          playbackSpeed={speed}
          onTogglePause={togglePause}
          onChangeSpeed={setSpeed}
          onStepBackward={() => seek(ply - 1)}
          onStepForward={() => seek(ply + 1)}
          showStepControls
        />
        <Card className="p-4">
          <h2 className="font-mono text-sm text-accent mb-2">MOVES</h2>
          <ol className={`grid ${ring ? 'grid-cols-[auto_1fr]' : 'grid-cols-[auto_1fr_1fr]'} gap-x-3 gap-y-1 font-mono text-xs max-h-72 overflow-y-auto`}>
            {Array.from({ length: Math.ceil((total + lead) / perRow) }, (_, row) => (
              <li key={row} className="contents">
                <span className="text-muted-foreground">{row + 1}.</span>
                {(ring ? [row] : [row * 2 - lead, row * 2 + 1 - lead]).map((i) =>
                  i >= 0 && i < total ? (
                    <button
                      key={i}
                      type="button"
                      onClick={() => seek(i + 1)}
                      aria-current={ply === i + 1 ? 'step' : undefined}
                      className={`text-left rounded px-1 min-h-6 ${ply === i + 1 ? 'bg-accent text-black' : 'hover:text-accent'}`}
                    >
                      {label(i)}
                    </button>
                  ) : (
                    <span key={i} />
                  ),
                )}
              </li>
            ))}
          </ol>
          <p className="font-mono text-xs text-muted-foreground mt-3 border-t border-primary/10 pt-2">
            {match.result ? 'Result' : 'Live'}: {resultText} · {total} plies{match.seed !== undefined ? ` · seed ${match.seed}` : ''}
          </p>
        </Card>
        {aside}
      </div>
    </div>
  );
}

/** The board after `ply` moves, whatever the game. `still` turns piece animation off, for video frames. */
export function ReplayBoard({ match, positions, ply, still }: { match: ReplayMatch; positions: string[]; ply: number; still?: boolean }) {
  const lastMove = ply > 0 ? match.moves[ply - 1] : undefined;
  return match.game === 'tictactoe' ? (
    <TttBoard board={positions[ply]} highlight={lastMove?.san} />
  ) : match.game === 'othello' ? (
    <OthelloBoard board={positions[ply]} highlight={lastMove?.san} />
  ) : match.game === 'checkers' ? (
    <CheckersBoard board={positions[ply]} highlight={lastMove?.san} />
  ) : match.game === 'go' ? (
    <GoBoard board={positions[ply]} highlight={lastMove?.san} />
  ) : match.game === 'battleship' ? (
    <BattleshipBoard board={positions[ply]} ply={ply} highlight={lastMove?.san} />
  ) : match.game === 'holdem' ? (
    <HoldemBoard board={positions[ply]} />
  ) : match.game === 'liarsdice' ? (
    <LiarsDiceBoard board={positions[ply]} />
  ) : match.game === 'connect4' ? (
    // The disc that just landed: the one cell that differs from the previous position.
    <C4Board board={positions[ply]} highlight={ply > 0 ? [...positions[ply]].findIndex((c, i) => c !== positions[ply - 1][i]) : undefined} />
  ) : (
    <Chessboard
      options={{
        position: positions[ply],
        allowDragging: false,
        showAnimations: !still,
        boardOrientation: 'white',
        squareStyles: lastMove?.from && lastMove.to
          ? { [lastMove.from]: { background: 'rgba(163,230,53,.35)' }, [lastMove.to]: { background: 'rgba(163,230,53,.55)' } }
          : {},
      }}
    />
  );
}
