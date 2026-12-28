import type { ReactNode } from 'react';
import type { GameId } from '@/lib/arena/games';

/*
  One square picture per game, drawn on a 100×100 canvas in the theme's colours. They are decoration beside
  the game's name, so they are hidden from assistive tech.
*/

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Chess silhouettes in a 10×10 cell. */
const PIECES: Record<string, string> = {
  p: 'M5 2a1.6 1.6 0 0 1 1.1 2.8L7 7.5h.5V9h-5V7.5H3l.9-2.7A1.6 1.6 0 0 1 5 2z',
  r: 'M2.3 1.5h1.2v1h.9v-1h1.2v1h.9v-1h1.2V4L7 4.6v2.6l.8.6V9H2.2V7.8l.8-.6V4.6L2.3 4z',
  n: 'M4.4 1.2 5 2.1c2 .3 3 2 2.9 6.9H3c0-1.8 1.7-2.4 1.8-4L3 6 1.8 5.2l1.7-2.8z',
  b: 'M5 .8a.7.7 0 0 1 .5 1.2C6.9 3 7.4 4.6 6.3 5.8L7 7.5h.6V9H2.4V7.5H3l.7-1.7C2.6 4.6 3.1 3 4.5 2A.7.7 0 0 1 5 .8z',
  q: 'm1.4 2.2 1.8 1.9.4-2.7L5 3.9l1.4-2.5.4 2.7 1.8-1.9-1 5.3V9H2.4V7.5z',
  k: 'M4.5.6h1v.9h.9v.9h-.9v.8c2.6-.7 4 1.3 2.1 3.4V9H2.4V6.6C.5 4.5 1.9 2.5 4.5 3.2v-.8h-.9v-.9h.9z',
};

function Squares() {
  return range(64).map((i) => {
    const [r, c] = [Math.floor(i / 8), i % 8];
    return <rect key={i} x={10 + c * 10} y={10 + r * 10} width={10} height={10} className={(r + c) % 2 ? 'fill-black/80' : 'fill-primary/25'} />;
  });
}

/** Draws every cell of a text board that isn't empty. */
const cells = (rows: string[], draw: (piece: string, col: number, row: number) => ReactNode) =>
  rows.flatMap((line, r) => [...line].map((p, c) => (p === '.' ? null : <g key={`${r}-${c}`}>{draw(p, c, r)}</g>)));

function Chess() {
  // The Ruy Lopez: 1. e4 e5 2. Nf3 Nc6 3. Bb5.
  const rows = ['r.bqkbnr', 'pppp.ppp', '..n.....', '.B..p...', '....P...', '.....N..', 'PPPP.PPP', 'RNBQK..R'];
  return (
    <>
      <Squares />
      {cells(rows, (p, c, r) => (
        <path d={PIECES[p.toLowerCase()]} transform={`translate(${10 + c * 10} ${10 + r * 10})`} strokeWidth={0.5} className={p < 'a' ? 'fill-white stroke-black' : 'fill-accent stroke-black'} />
      ))}
    </>
  );
}

function Checkers() {
  const rows = ['.b.b.b.b', 'b.b...b.', '.b.b.b.b', '..b.....', '.w......', 'w...w.w.', '.w.w.w.w', 'w.w.w.w.'];
  return (
    <>
      <Squares />
      {cells(rows, (p, c, r) => (
        <g className={p === 'w' ? 'fill-white stroke-black' : 'fill-destructive stroke-black'} strokeWidth={0.5}>
          <circle cx={15 + c * 10} cy={15 + r * 10} r={3.9} />
          <circle cx={15 + c * 10} cy={15 + r * 10} r={2.3} fill="none" strokeOpacity={0.6} />
        </g>
      ))}
    </>
  );
}

function TicTacToe() {
  const at = (c: number, r: number) => `translate(${23 + c * 27} ${23 + r * 27})`;
  return (
    <g fill="none" strokeLinecap="round">
      <path d="M36.5 11v78M63.5 11v78M11 36.5h78M11 63.5h78" className="stroke-primary/50" strokeWidth={2} />
      {cells(['X.X', '.X.', 'O.O'], (p, c, r) =>
        p === 'X' ? <path d="m-7-7 14 14m0-14-14 14" transform={at(c, r)} className="stroke-accent" strokeWidth={4} /> : <circle r={8} transform={at(c, r)} className="stroke-primary" strokeWidth={4} />,
      )}
    </g>
  );
}

function ConnectFour() {
  const rows = ['-------', '-------', '---Y---', '--YR-R-', '-YRRYY-', 'YRYRRYR'];
  return (
    <>
      <rect x={8} y={14} width={84} height={72} rx={5} className="fill-primary/20 stroke-primary/50" />
      {cells(rows, (d, c, r) => (
        <circle cx={15.5 + c * 11.5} cy={21.5 + r * 11.4} r={4.6} className={d === 'R' ? 'fill-destructive' : d === 'Y' ? 'fill-yellow-400' : 'fill-black/80'} />
      ))}
    </>
  );
}

function Othello() {
  const rows = ['........', '..W.....', '..BWB...', '..BBWB..', '..BWBB..', '.BWWW...', '....W...', '........'];
  return (
    <>
      <rect x={10} y={10} width={80} height={80} className="fill-green-900 stroke-primary/50" />
      <path d={range(7).map((i) => `M${20 + i * 10} 10v80M10 ${20 + i * 10}h80`).join('')} className="stroke-black/60" strokeWidth={0.6} />
      {cells(rows, (d, c, r) => <circle cx={15 + c * 10} cy={15 + r * 10} r={4} className={d === 'B' ? 'fill-black' : 'fill-white'} />)}
    </>
  );
}

function Go() {
  const rows = ['.........', '..BW.W...', '..B.W.B..', '...BWB...', '..WB.B...', '..WWB..B.', '....WWB..', '.....W...', '.........'];
  return (
    <>
      <path d={range(9).map((i) => `M10 ${10 + i * 10}h80M${10 + i * 10} 10v80`).join('')} className="stroke-primary/50" strokeWidth={0.6} />
      {cells(rows, (d, c, r) => <circle cx={10 + c * 10} cy={10 + r * 10} r={4.5} strokeWidth={0.8} className={d === 'B' ? 'fill-black stroke-primary' : 'fill-white stroke-white'} />)}
    </>
  );
}

function Battleship() {
  const ships = [[1, 1, 5, 1], [7, 2, 1, 4], [1, 4, 3, 1], [4, 6, 1, 3], [7, 8, 2, 1]]; // column, row, width, height
  const hits = [[1, 1], [2, 1], [3, 1], [7, 4], [4, 7]];
  const misses = [[5, 3], [8, 6], [2, 6], [0, 8], [6, 0], [9, 1]];
  return (
    <>
      <rect x={10} y={10} width={80} height={80} className="fill-cyan-900/50 stroke-primary/50" />
      <path d={range(9).map((i) => `M${18 + i * 8} 10v80M10 ${18 + i * 8}h80`).join('')} className="stroke-primary/25" strokeWidth={0.5} />
      {ships.map(([c, r, w, h]) => <rect key={`${c}-${r}`} x={11 + c * 8} y={11 + r * 8} width={w * 8 - 2} height={h * 8 - 2} rx={3} className="fill-slate-400" />)}
      {hits.map(([c, r]) => <path key={`${c}-${r}`} d="m-2.2-2.2 4.4 4.4m0-4.4-4.4 4.4" transform={`translate(${14 + c * 8} ${14 + r * 8})`} className="stroke-destructive" strokeWidth={1.8} strokeLinecap="round" />)}
      {misses.map(([c, r]) => <circle key={`${c}-${r}`} cx={14 + c * 8} cy={14 + r * 8} r={1.3} className="fill-white/70" />)}
    </>
  );
}

/** Suits in a 10×10 cell. */
const SUITS = {
  heart: 'M5 9C1.5 6.3.8 4.8.8 3.3A2.2 2.2 0 0 1 5 2.3a2.2 2.2 0 0 1 4.2 1C9.2 4.8 8.5 6.3 5 9z',
  spade: 'M5 1c3.5 2.7 4.2 4 4.2 5.2a2 2 0 0 1-3.5 1.3L6.3 9H3.7l.6-1.5A2 2 0 0 1 .8 6.2C.8 5 1.5 3.7 5 1z',
};

function PlayingCard({ x, y, rotate = 0, scale = 1, rank, suit }: { x: number; y: number; rotate?: number; scale?: number; rank: string; suit: keyof typeof SUITS }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) scale(${scale})`} className={suit === 'heart' ? 'fill-destructive' : 'fill-black'}>
      <rect x={-12} y={-17} width={24} height={34} rx={3} className="fill-white stroke-black" strokeWidth={0.6} />
      <text x={-9.5} y={-6} fontSize={10} fontWeight={700}>{rank}</text>
      <path d={SUITS[suit]} transform="translate(-7 -4) scale(1.5)" />
    </g>
  );
}

function Holdem() {
  return (
    <>
      <ellipse cx={50} cy={50} rx={44} ry={36} className="fill-green-900 stroke-primary/50" strokeWidth={2} />
      <PlayingCard x={30} y={33} scale={0.7} rank="K" suit="spade" />
      <PlayingCard x={50} y={33} scale={0.7} rank="9" suit="heart" />
      <PlayingCard x={70} y={33} scale={0.7} rank="A" suit="heart" />
      <PlayingCard x={41} y={67} rotate={-10} rank="A" suit="spade" />
      <PlayingCard x={60} y={67} rotate={10} rank="K" suit="heart" />
      {range(3).map((i) => <ellipse key={i} cx={82} cy={62 - i * 3.5} rx={6} ry={3} className="fill-yellow-400 stroke-black" strokeWidth={0.7} />)}
    </>
  );
}

/** Which cells of a 3×3 grid hold a pip. */
const PIPS: Record<number, number[]> = { 1: [4], 3: [0, 4, 8], 5: [0, 2, 4, 6, 8] };

function LiarsDice() {
  const dice = [[5, 27, 74, -8], [3, 51, 80, 5], [5, 75, 73, 14], [1, 78, 46, -12]]; // value, x, y, angle
  return (
    <>
      <path d="M19 55 27 17q17-7 34 0l8 38q-25 11-50 0z" className="fill-orange-900 stroke-orange-400" strokeWidth={1.5} strokeLinejoin="round" />
      <path d="M22.5 40q21.5 9 43 0" fill="none" className="stroke-orange-400/70" strokeWidth={1.5} />
      {dice.map(([value, x, y, angle]) => (
        <g key={x} transform={`translate(${x} ${y}) rotate(${angle})`}>
          <rect x={-10} y={-10} width={20} height={20} rx={4} className="fill-white stroke-black" strokeWidth={0.6} />
          {PIPS[value].map((p) => <circle key={p} cx={((p % 3) - 1) * 5.5} cy={(Math.floor(p / 3) - 1) * 5.5} r={1.9} className={value === 1 ? 'fill-destructive' : 'fill-black'} />)}
        </g>
      ))}
    </>
  );
}

const ART: Record<GameId, () => ReactNode> = {
  chess: Chess, checkers: Checkers, tictactoe: TicTacToe, connect4: ConnectFour, othello: Othello, go: Go, battleship: Battleship, holdem: Holdem, liarsdice: LiarsDice,
};

/** The square picture for a game. */
export function GameArt({ game, className }: { game: GameId; className?: string }) {
  const Art = ART[game];
  return <svg viewBox="4 4 92 92" aria-hidden="true" focusable="false" data-game={game} className={className}><Art /></svg>;
}
