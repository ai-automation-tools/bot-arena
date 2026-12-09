import type { MatchResult, ProtocolDefinition } from "../match-runner";
import { seededRng, type Rng } from "../house-bots";

/**
 * Othello (Reversi) for Bot Arena. Seats are `"black"` (moves first) and `"white"`.
 *
 * Eight columns a-h left to right, eight rows 1-8 top to bottom, so black's first moves are d3, c4, f5 and
 * e6. A move is a square that flips at least one disc, or `"pass"` when the side to move has no such square
 * (and only then). The game ends when neither side can move; more discs wins. The board is a 64-character
 * string in reading order: index 0 is a1 (top left), index 63 is h8, "." for empty, "B" and "W" for discs.
 */

export type OthelloSeat = "black" | "white";
type Disc = "B" | "W";

export interface OthelloState {
  board: string;
  currentPlayer: OthelloSeat;
  /** Squares played so far, "pass" included, e.g. ["d3", "c5", "pass"]. */
  moveHistory: string[];
}

export interface OthelloMove {
  square: string; // "d3" or "pass"
}

export const OTHELLO_START = `${".".repeat(27)}WB${".".repeat(6)}BW${".".repeat(27)}`;
const DISC: Record<OthelloSeat, Disc> = { black: "B", white: "W" };
const other = (d: Disc): Disc => (d === "B" ? "W" : "B");
const DIRS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const CENTRE = [27, 28, 35, 36];

export const squareName = (i: number) => `${"abcdefgh"[i % 8]}${Math.floor(i / 8) + 1}`;
const squareIndex = (name: string) => (Number(name[1]) - 1) * 8 + "abcdefgh".indexOf(name[0]);

/** The discs a `me` disc on `i` would flip; empty if `i` is taken or flips nothing. Works on the string or a copy as an array. */
export function flips(cells: ArrayLike<string>, i: number, me: Disc): number[] {
  if (cells[i] !== ".") return [];
  const them = other(me);
  const r = Math.floor(i / 8);
  const c = i % 8;
  const out: number[] = [];
  for (const [dr, dc] of DIRS) {
    const line: number[] = [];
    let rr = r + dr;
    let cc = c + dc;
    while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && cells[rr * 8 + cc] === them) {
      line.push(rr * 8 + cc);
      rr += dr;
      cc += dc;
    }
    if (line.length && rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && cells[rr * 8 + cc] === me) out.push(...line);
  }
  return out;
}

/** The squares `me` can play, as indices. */
function playable(cells: ArrayLike<string>, me: Disc): number[] {
  const out: number[] = [];
  for (let i = 0; i < 64; i++) if (cells[i] === "." && flips(cells, i, me).length) out.push(i);
  return out;
}

const count = (board: string, d: Disc | ".") => [...board].filter((c) => c === d).length;

/** Neither side has a square to play. */
export const othelloOver = (board: string) => !playable(board, "B").length && !playable(board, "W").length;

export function createOthelloState(board = OTHELLO_START): OthelloState {
  if (!/^[.BW]{64}$/.test(board)) throw new Error(`Bad Othello board: 64 cells of ".", "B" or "W", a1 to h8 in reading order`);
  if (CENTRE.some((i) => board[i] === ".")) throw new Error("Impossible Othello board: the four centre squares d4, e4, d5 and e5 are never empty");
  return { board, currentPlayer: "black", moveHistory: [] };
}

/** The squares the side to move can play, ["pass"] if none, or [] once the game is over. */
export function othelloLegalMoves(state: OthelloState): string[] {
  if (othelloOver(state.board)) return [];
  const squares = playable(state.board, DISC[state.currentPlayer]);
  return squares.length ? squares.map(squareName) : ["pass"];
}

/** "d3", "D3" or "pass" to a legal move here, or why it isn't one. */
export function parseOthelloMove(state: OthelloState, input: unknown): { move: OthelloMove; san: string } | { error: string } {
  const raw = typeof input === "string" ? input.trim().toLowerCase() : "";
  const legal = othelloLegalMoves(state);
  if (!legal.includes(raw)) {
    const hint = legal[0] === "pass" ? ' You have no square that flips a disc, so send "pass".' : "";
    return { error: `Illegal or unreadable move ${JSON.stringify(input)}.${hint} Legal moves: ${legal.join(", ")}` };
  }
  return { move: { square: raw }, san: raw };
}

export function othelloBoardText(board: string): string {
  const rows = Array.from({ length: 8 }, (_, r) => `${r + 1} ${[...board.slice(r * 8, r * 8 + 8)].join(" ")}`);
  return ["  a b c d e f g h", ...rows].join("\n");
}

export function applyOthelloMove(state: OthelloState, square: string): OthelloState {
  if (!othelloLegalMoves(state).includes(square)) throw new Error(`Illegal Othello move ${JSON.stringify(square)} on ${state.board}`);
  const next = state.currentPlayer === "black" ? "white" : "black";
  const moveHistory = [...state.moveHistory, square];
  if (square === "pass") return { board: state.board, currentPlayer: next, moveHistory };
  const me = DISC[state.currentPlayer];
  const i = squareIndex(square);
  const cells = [...state.board];
  for (const f of [i, ...flips(state.board, i, me)]) cells[f] = me;
  return { board: cells.join(""), currentPlayer: next, moveHistory };
}

export const othelloProtocol: ProtocolDefinition<OthelloState, OthelloMove> = {
  id: "othello",
  name: "Othello",
  initializeState: () => createOthelloState(),

  validateMove(state, move, playerId) {
    if (othelloOver(state.board)) return { legal: false, messages: ["The game is already over"], violations: ["GAME_OVER"] };
    if (playerId !== state.currentPlayer) return { legal: false, messages: [`It is ${state.currentPlayer}'s move`], violations: ["WRONG_PLAYER"] };
    const parsed = parseOthelloMove(state, move?.square ?? move);
    return "error" in parsed ? { legal: false, messages: [parsed.error], violations: ["ILLEGAL_MOVE"] } : { legal: true, messages: [], violations: [] };
  },

  applyMove: (state, move) => applyOthelloMove(state, move.square),

  checkCompletion(state, turns) {
    if (!othelloOver(state.board)) return { complete: false };
    const statistics = { totalTurns: turns.length, durationMs: 0, players: {} };
    const b = count(state.board, "B");
    const w = count(state.board, "W");
    if (b === w) return { complete: true, result: { outcome: "draw", reason: `equal disc count, ${b} each`, scores: { black: 0.5, white: 0.5 }, statistics } };
    const [winner, loser] = b > w ? ["black", "white"] : ["white", "black"];
    const result: MatchResult = { outcome: "win", winnerId: winner, loserId: loser, reason: `disc count, ${Math.max(b, w)} to ${Math.min(b, w)}`, scores: { [winner]: 1, [loser]: 0 }, statistics };
    return { complete: true, result };
  },

  getNextPlayer: (state) => state.currentPlayer,
  serializeStateForBot: (state) => state,
};

/** Disc counts for the turn view. */
export const othelloDiscs = (board: string) => ({ black: count(board, "B"), white: count(board, "W") });

// ---------------------------------------------------------------- house bots

/** How much a square is worth holding: corners most, the squares that give a corner away least. */
// prettier-ignore
const WEIGHTS = [
  100, -20, 10,  5,  5, 10, -20, 100,
  -20, -50, -2, -2, -2, -2, -50, -20,
   10,  -2,  1,  1,  1,  1,  -2,  10,
    5,  -2,  1,  0,  0,  1,  -2,   5,
    5,  -2,  1,  0,  0,  1,  -2,   5,
   10,  -2,  1,  1,  1,  1,  -2,  10,
  -20, -50, -2, -2, -2, -2, -50, -20,
  100, -20, 10,  5,  5, 10, -20, 100,
];
const WIN = 1_000_000;

class OutOfBudget extends Error {}

/**
 * Negamax with alpha-beta `depth` plies deep, best squares first, scored by square weights plus mobility; a
 * finished game scores by discs, past anything the weights can reach. Stops at `nodeBudget` positions (so a
 * seed plays the same game anywhere) or `deadline`, keeping the last finished depth. With `solveEmpties` or fewer
 * empty squares left it searches to the end of the game instead, so it plays the endgame perfectly.
 */
function bestSquare(state: OthelloState, rng: Rng, depth: number, nodeBudget: number, solveEmpties: number, deadline: number): string {
  const cells = [...state.board];
  const me = DISC[state.currentPlayer];
  let nodes = 0;

  const score = (who: Disc, moves: number): number => {
    const them = other(who);
    let s = 5 * (moves - playable(cells, them).length);
    for (let i = 0; i < 64; i++) s += cells[i] === who ? WEIGHTS[i] : cells[i] === them ? -WEIGHTS[i] : 0;
    return s;
  };
  const final = (who: Disc) => {
    const diff = cells.filter((c) => c === who).length - cells.filter((c) => c === other(who)).length;
    return diff > 0 ? WIN + diff : diff < 0 ? -WIN + diff : 0;
  };
  const byWeight = (a: number, b: number) => WEIGHTS[b] - WEIGHTS[a];

  const negamax = (who: Disc, d: number, alpha: number, beta: number, passed: boolean): number => {
    if (++nodes > nodeBudget || ((nodes & 1023) === 0 && Date.now() > deadline)) throw new OutOfBudget();
    const moves = playable(cells, who);
    if (!moves.length) return passed ? final(who) : -negamax(other(who), d, -beta, -alpha, true);
    if (d === 0) return score(who, moves.length);
    for (const i of moves.sort(byWeight)) {
      const flipped = flips(cells, i, who);
      cells[i] = who;
      for (const f of flipped) cells[f] = who;
      const s = -negamax(other(who), d - 1, -beta, -alpha, false);
      cells[i] = ".";
      for (const f of flipped) cells[f] = other(who);
      if (s >= beta) return s;
      if (s > alpha) alpha = s;
    }
    return alpha;
  };

  const roots = playable(cells, me);
  if (!roots.length) return "pass";
  // Shuffle first: ties go to the first found, so equal squares vary by seed.
  for (let i = roots.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [roots[i], roots[j]] = [roots[j], roots[i]];
  }
  const empties = count(state.board, ".");
  const maxDepth = empties <= solveEmpties ? empties : depth;
  let best = roots[0];
  for (let d = 1; d <= maxDepth; d++) {
    let alpha = -Infinity;
    let pick = roots[0];
    try {
      for (const i of roots) {
        const flipped = flips(cells, i, me);
        cells[i] = me;
        for (const f of flipped) cells[f] = me;
        const s = -negamax(other(me), d - 1, -Infinity, -alpha, false);
        cells[i] = ".";
        for (const f of flipped) cells[f] = other(me);
        if (s > alpha) [pick, alpha] = [i, s];
      }
    } catch (e) {
      if (!(e instanceof OutOfBudget)) throw e;
      break; // the board is left mid-line, but only `best` is used from here
    }
    best = pick;
    if (alpha >= WIN) break; // a forced win: no need to look deeper
  }
  return squareName(best);
}

export type OthelloBot = (state: OthelloState, timeoutMs?: number) => OthelloMove;

export const othelloRandom = (rng: Rng): OthelloBot => (state) => {
  const legal = othelloLegalMoves(state);
  return { square: legal[Math.floor(rng() * legal.length)] };
};

/** Longest an Othello house bot thinks, whatever the clock allows: house bots run on the server's thread. */
const OTHELLO_MAX_MS = 1500;

export const othelloMinimax = (depth: number, nodeBudget: number, solveEmpties = 0) => (rng: Rng): OthelloBot => (state, timeoutMs = 120_000) => ({
  square: bestSquare(state, rng, depth, nodeBudget, solveEmpties, Date.now() + Math.min(OTHELLO_MAX_MS, timeoutMs / 4)),
});

export const OTHELLO_HOUSE_BOTS = {
  "random-mover": { name: "Random Mover", create: othelloRandom },
  "search-engine": { name: "Minimax", create: othelloMinimax(3, 50_000) },
  "strong-engine": { name: "Deep Minimax", create: othelloMinimax(4, 500_000, 10) },
} as const;

/** A house-bot game for the demo, played the same way every time for a given seed. */
export function playOthelloDemo(id: string, seed: number, black: keyof typeof OTHELLO_HOUSE_BOTS, white: keyof typeof OTHELLO_HOUSE_BOTS) {
  const rng = seededRng(seed);
  const bots = { black: OTHELLO_HOUSE_BOTS[black].create(rng), white: OTHELLO_HOUSE_BOTS[white].create(rng) };
  let state = createOthelloState();
  while (!othelloOver(state.board)) state = applyOthelloMove(state, bots[state.currentPlayer](state).square);
  const { result: r } = othelloProtocol.checkCompletion(state, []);
  return {
    id,
    game: "othello" as const,
    seed,
    players: { black: { name: OTHELLO_HOUSE_BOTS[black].name }, white: { name: OTHELLO_HOUSE_BOTS[white].name } },
    startPosition: OTHELLO_START,
    moves: state.moveHistory.map((san) => ({ san })),
    result: { winner: r?.outcome === "win" ? (r.winnerId as OthelloSeat) : null, reason: r?.reason ?? "" },
  };
}
