/**
 * The demo replay: every fixture replays to its stored final position, and the player steps and scrubs.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MatchReplay } from '../match-replay';
import { DEMO_REPLAYS, replayPositions } from '@/lib/demo-replay';
import { c4Winner } from '@/lib/protocols/connect4';
import { othelloOver } from '@/lib/protocols/othello';
import { checkersPieces } from '@/lib/protocols/checkers';
import { goScore } from '@/lib/protocols/go';

// The real board draws through DnD and ResizeObserver; the test only needs the position it was given.
jest.mock('react-chessboard', () => ({
  Chessboard: ({ options }: { options: { position: string } }) => <div data-testid="board">{options.position}</div>,
}));
// lucide-react ships ESM only, which Jest doesn't transform; the icons don't matter here.
jest.mock('lucide-react', () => ({ Play: () => null, Pause: () => null, SkipForward: () => null, SkipBack: () => null, Gauge: () => null }));

const chessReplays = DEMO_REPLAYS.filter((m) => m.game === 'chess');
const match = chessReplays.reduce((a, b) => (a.moves.length <= b.moves.length ? a : b));
const fens = replayPositions(match);
const board = () => screen.getByTestId('board').textContent;

describe('demo replays', () => {
  it.each(chessReplays.map((m) => [m.id, m] as const))('%s replays to its final position', (_, m) => {
    const all = replayPositions(m);
    expect(all).toHaveLength(m.moves.length + 1);
    expect(all.at(-1)).toBe(m.finalFen);
  });
});

describe('Connect Four demo replays', () => {
  const c4 = DEMO_REPLAYS.filter((m) => m.game === 'connect4');
  it.each(c4.map((m) => [m.id, m] as const))('%s replays to four in a row for the stored winner', (_, m) => {
    const all = replayPositions(m);
    expect(all).toHaveLength(m.moves.length + 1);
    expect(c4Winner(all.at(-1)!)).toBe(m.result?.winner);
  });
  it('draws the board with the landed disc marked', () => {
    jest.useFakeTimers();
    render(<MatchReplay match={c4[0]} />);
    act(() => jest.advanceTimersByTime(1000)); // one ply at 1x
    const board = screen.getByRole('img', { name: /Connect Four board: 1 red and 0 yellow discs/ });
    expect(board.querySelectorAll('.ring-2')).toHaveLength(1);
    jest.useRealTimers();
  });
});

describe('Othello demo replays', () => {
  const games = DEMO_REPLAYS.filter((m) => m.game === 'othello');
  it.each(games.map((m) => [m.id, m] as const))('%s replays to a finished board with the stored winner ahead', (_, m) => {
    const last = replayPositions(m).at(-1)!;
    expect(othelloOver(last)).toBe(true);
    const ahead = [...last].filter((c) => c === 'B').length > [...last].filter((c) => c === 'W').length ? 'black' : 'white';
    expect(m.result?.winner).toBe(ahead);
  });
  it('draws the board with the last move marked', () => {
    jest.useFakeTimers();
    render(<MatchReplay match={games[0]} />);
    act(() => jest.advanceTimersByTime(1000)); // one ply at 1x: black plays and flips one disc
    const board = screen.getByRole('img', { name: /Othello board: 4 black and 1 white discs/ });
    expect(board.querySelectorAll('.ring-2')).toHaveLength(1);
    jest.useRealTimers();
  });
});

describe('Checkers demo replays', () => {
  const games = DEMO_REPLAYS.filter((m) => m.game === 'checkers');
  it.each(games.map((m) => [m.id, m] as const))('%s replays to the stored result', (_, m) => {
    const all = replayPositions(m);
    expect(all).toHaveLength(m.moves.length + 1);
    const pieces = checkersPieces(all.at(-1)!);
    if (m.result?.winner) expect(pieces[m.result.winner as 'black' | 'white']).toBeGreaterThan(0);
  });
  it('draws the board with the last move marked', () => {
    jest.useFakeTimers();
    render(<MatchReplay match={games[0]} />);
    act(() => jest.advanceTimersByTime(1000));
    const board = screen.getByRole('img', { name: /Checkers board: 12 black .* and 12 white/ });
    expect(board.querySelectorAll('.ring-2')).toHaveLength(1);
    jest.useRealTimers();
  });
});

describe('Go demo replays', () => {
  const games = DEMO_REPLAYS.filter((m) => m.game === 'go');
  it.each(games.map((m) => [m.id, m] as const))('%s replays to two passes with the stored winner ahead', (_, m) => {
    const all = replayPositions(m);
    expect(all).toHaveLength(m.moves.length + 1);
    expect(m.moves.slice(-2).map((mv) => mv.san)).toEqual(['pass', 'pass']);
    const sc = goScore(all.at(-1)!);
    expect(m.result?.winner).toBe(sc.black > sc.white ? 'black' : 'white');
  });
  it('draws the 9x9 board with the last stone marked', () => {
    jest.useFakeTimers();
    render(<MatchReplay match={games[0]} />);
    act(() => jest.advanceTimersByTime(1000));
    expect(screen.getByRole('img', { name: /9 by 9 Go board: 1 black and 0 white stones/ })).toBeInTheDocument();
    expect(screen.getByTestId('last-move-marker')).toBeInTheDocument();
    jest.useRealTimers();
  });
});

describe('Battleship demo replays', () => {
  const games = DEMO_REPLAYS.filter((m) => m.game === 'battleship');
  it.each(games.map((m) => [m.id, m] as const))('%s replays to all 17 ship cells sunk on the losing fleet', (_, m) => {
    const all = replayPositions(m);
    expect(all).toHaveLength(m.moves.length + 1);
    const [blueGrid, redGrid] = all.at(-1)!.split('/');
    const loserGrid = m.result?.winner === 'blue' ? redGrid : blueGrid;
    expect([...loserGrid].filter((c) => c === 'X')).toHaveLength(17);
  });
  it('draws both fleets with the newly placed Carrier highlighted on ply 1', () => {
    jest.useFakeTimers();
    render(<MatchReplay match={games[0]} />);
    act(() => jest.advanceTimersByTime(1000));
    const board = screen.getByRole('img', { name: /Battleship board: blue fleet 5 intact and 0 hit cells/ });
    expect(board.querySelectorAll('.ring-2')).toHaveLength(5);
    jest.useRealTimers();
  });
});

describe('Texas Holdem demo replays', () => {
  const games = DEMO_REPLAYS.filter((m) => m.game === 'holdem');
  it.each(games.map((m) => [m.id, m] as const))('%s replays to its stored chip winner with 2000 chips conserved', (_, m) => {
    const all = replayPositions(m);
    expect(all).toHaveLength(m.moves.length + 1);
    const last = JSON.parse(all.at(-1)!);
    expect(last.stacks.p1 + last.stacks.p2).toBe(2000);
    if (m.result?.winner) {
      const loser = m.result.winner === 'p1' ? 'p2' : 'p1';
      expect(last.stacks[m.result.winner]).toBeGreaterThan(last.stacks[loser]);
    }
  });
  it('draws the poker table with stacks, pot and cards', () => {
    render(<MatchReplay match={games[0]} />);
    expect(screen.getByRole('img', { name: /Texas Hold'em hand 1 of 10, preflop, pot 15/ })).toBeInTheDocument();
  });
});

describe("Liar's Dice demo replays", () => {
  const games = DEMO_REPLAYS.filter((m) => m.game === 'liarsdice');
  it.each(games.map((m) => [m.id, m] as const))('%s replays until one side has no dice', (_, m) => {
    const all = replayPositions(m);
    expect(all).toHaveLength(m.moves.length + 1);
    const { dice } = JSON.parse(all.at(-1)!);
    expect(dice[m.result!.winner!].length).toBeGreaterThan(0);
    expect(dice[m.result!.winner === 'p1' ? 'p2' : 'p1']).toEqual([]);
  });
  it('draws both hands, then the bid, then the challenge', () => {
    render(<MatchReplay match={games[0]} />);
    expect(screen.getByRole('img', { name: /Liar's Dice round 1, p1 dice( \d){5}, p2 dice( \d){5}, no bid yet/ })).toBeInTheDocument();
    const scrub = (ply: number) => fireEvent.change(screen.getByRole('slider'), { target: { value: String(ply) } });
    scrub(1);
    expect(screen.getByRole('img', { name: /p1 bid \d+ dice of face \d/ })).toBeInTheDocument();
    scrub(games[0].moves.findIndex((m) => m.san === 'liar') + 1);
    expect(screen.getByRole('img', { name: /round 2, .*last round p[12] called .* lost a die/ })).toBeInTheDocument();
  });
});

describe('MatchReplay', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('autoplays, pauses, steps and jumps to a move', () => {
    render(<MatchReplay match={match} />);
    expect(board()).toBe(fens[0]);

    act(() => jest.advanceTimersByTime(1000));
    expect(board()).toBe(fens[1]);

    fireEvent.keyDown(window, { key: ' ' }); // pause
    act(() => jest.advanceTimersByTime(5000));
    expect(board()).toBe(fens[1]);

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(board()).toBe(fens[3]);
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(board()).toBe(fens[2]);

    const last = match.moves.length;
    fireEvent.click(screen.getAllByRole('button', { name: match.moves[last - 1].san }).at(-1)!);
    expect(board()).toBe(match.finalFen);
    expect(screen.getByText(/PLY \d+\/\d+/).textContent).toBe(`PLY ${last}/${last}`);
  });

  it('names its controls and keeps the board out of the tab order', () => {
    render(<MatchReplay match={match} />);
    expect(screen.getByRole('button', { name: 'Step back' })).toBeEnabled(); // usable while playing
    expect(screen.getByRole('button', { name: 'Step forward' })).toBeEnabled();
    const scrubber = screen.getByRole('slider', { name: 'Scrub through the match' });
    expect(scrubber).toHaveAttribute('aria-valuetext', `Ply 0 of ${match.moves.length}`);
    fireEvent.change(scrubber, { target: { value: '1' } });
    expect(board()).toBe(fens[1]);
    expect(scrubber).toHaveAttribute('aria-valuetext', `Ply 1 of ${match.moves.length}: ${match.moves[0].san}`);
    expect(screen.getByTestId('replay-board')).toHaveAttribute('inert');
  });

  it('runs to the end and shows the result', () => {
    render(<MatchReplay match={match} />);
    fireEvent.keyDown(window, { key: '4' }); // 4x
    // Each ply schedules the next timer after it renders, so advance one ply at a time.
    for (let i = 0; i < match.moves.length; i++) act(() => jest.advanceTimersByTime(250));
    expect(board()).toBe(match.finalFen);
    expect(screen.getByText(new RegExp(`by ${match.result!.reason}`, 'i'), { selector: '[aria-live]' })).toBeInTheDocument();
  });
});
