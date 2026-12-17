import type { MatchResult, ProtocolDefinition } from "../match-runner";
import { seededRng, type Rng } from "../house-bots";

/**
 * Checkers (English draughts) for Bot Arena. Seats are `"black"` (moves first) and `"white"`.
 *
 * 8x8 board, columns a-h left to right and rows 8-1 top to bottom (same coordinates as chess, so dark
 * playable squares have `(row + col) % 2 === 1` and `a1` is dark). Black starts on ranks 1-3 moving up
 * toward rank 8; white starts on ranks 6-8 moving down toward rank 1. Captures are mandatory, multi-jumps
 * are one move written `a3xc5xe7`, a man reaching the back rank crowns to a king and ends its turn, and
 * 40 moves by each side (80 plies) without a capture or promotion is a draw.
 */

export type CheckersSeat = "black" | "white";
type Piece = "b" | "B" | "w" | "W";

export interface CheckersState {
  /** 64 cells in reading order: index 0 is a8 (top left), index 63 is h1 (bottom right). */
  board: string;
  currentPlayer: CheckersSeat;
  /** Half-moves since the last capture or promotion; draw at 80 (40 full moves). */
  quietPlies: number;
  /** Moves played so far, e.g. ["a3-b4", "b6-c5", "b4xd6"]. */
  moveHistory: string[];
}

export interface CheckersMove {
  /** Canonical move string: "a3-b4" for a step, "a3xc5" or "a3xc5xe7" for jumps. */
  notation: string;
}

export const QUIET_PLY_LIMIT = 80;

export const CHECKERS_START = (() => {
  const cells = Array<string>(64).fill(".");
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 === 0) continue;
      if (r < 3) cells[r * 8 + c] = "w";
      else if (r > 4) cells[r * 8 + c] = "b";
    }
  }
  return cells.join("");
})();

const FILES = "abcdefgh";
export const checkersSquareName = (i: number) => `${FILES[i % 8]}${8 - Math.floor(i / 8)}`;
export const checkersSquareIndex = (name: string) => (8 - Number(name[1])) * 8 + FILES.indexOf(name[0]);

const isDark = (i: number) => ((Math.floor(i / 8) + (i % 8)) & 1) === 1;
const ownerOf = (c: string): CheckersSeat | null => (c === "b" || c === "B" ? "black" : c === "w" || c === "W" ? "white" : null);
const isKing = (c: string) => c === "B" || c === "W";
const crownRow = (seat: CheckersSeat) => (seat === "black" ? 0 : 7);
const otherSeat = (seat: CheckersSeat): CheckersSeat => (seat === "black" ? "white" : "black");

const BLACK_DIRS = [[-1, -1], [-1, 1]] as const;
const WHITE_DIRS = [[1, -1], [1, 1]] as const;
const KING_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const;

function pieceDirs(piece: Piece) {
  if (piece === "b") return BLACK_DIRS;
  if (piece === "w") return WHITE_DIRS;
  return KING_DIRS;
}

interface GeneratedMove {
  notation: string;
  capture: boolean;
  promotion: boolean;
  path: number[];
  captured: number[];
}

function generateJumps(cells: string[], seat: CheckersSeat): GeneratedMove[] {
  const out: GeneratedMove[] = [];
  const enemy = otherSeat(seat);
  const crown = crownRow(seat);

  const dfs = (piece: Piece, sq: number, path: number[], captured: number[]) => {
    const r = Math.floor(sq / 8);
    const c = sq % 8;
    let jumped = false;
    for (const [dr, dc] of pieceDirs(piece)) {
      const mr = r + dr;
      const mc = c + dc;
      const lr = r + 2 * dr;
      const lc = c + 2 * dc;
      if (lr < 0 || lr >= 8 || lc < 0 || lc >= 8) continue;
      const mid = mr * 8 + mc;
      const land = lr * 8 + lc;
      if (ownerOf(cells[mid]) !== enemy || cells[land] !== ".") continue;
      jumped = true;
      const taken = cells[mid];
      cells[mid] = ".";
      const promoted = !isKing(piece) && lr === crown;
      path.push(land);
      captured.push(mid);
      if (promoted) {
        // English draughts: crowning ends the turn immediately, even if another jump would exist as a king.
        out.push({
          notation: path.map(checkersSquareName).join("x"),
          capture: true,
          promotion: true,
          path: [...path],
          captured: [...captured],
        });
      } else {
        dfs(piece, land, path, captured);
      }
      path.pop();
      captured.pop();
      cells[mid] = taken;
    }
    if (!jumped && captured.length > 0) {
      out.push({
        notation: path.map(checkersSquareName).join("x"),
        capture: true,
        promotion: false,
        path: [...path],
        captured: [...captured],
      });
    }
  };

  for (let i = 0; i < 64; i++) {
    const p = cells[i];
    if (ownerOf(p) !== seat) continue;
    cells[i] = ".";
    dfs(p as Piece, i, [i], []);
    cells[i] = p;
  }
  return out;
}

function generateMoves(board: string, seat: CheckersSeat): GeneratedMove[] {
  const cells = [...board];
  const jumps = generateJumps(cells, seat);
  if (jumps.length > 0) return jumps;

  const crown = crownRow(seat);
  const steps: GeneratedMove[] = [];
  for (let i = 0; i < 64; i++) {
    const p = cells[i];
    if (ownerOf(p) !== seat) continue;
    const r = Math.floor(i / 8);
    const c = i % 8;
    for (const [dr, dc] of pieceDirs(p as Piece)) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue;
      const to = nr * 8 + nc;
      if (cells[to] !== ".") continue;
      steps.push({
        notation: `${checkersSquareName(i)}-${checkersSquareName(to)}`,
        capture: false,
        promotion: !isKing(p) && nr === crown,
        path: [i, to],
        captured: [],
      });
    }
  }
  return steps;
}

export function createCheckersState(board = CHECKERS_START): CheckersState {
  if (!/^[.bBwW]{64}$/.test(board)) {
    throw new Error('Bad Checkers board: 64 cells of ".", "b", "B", "w" or "W", a8 to h1 in reading order');
  }
  for (let i = 0; i < 64; i++) {
    const c = board[i];
    if (c === ".") continue;
    if (!isDark(i)) throw new Error(`Impossible Checkers board: piece "${c}" on light square ${checkersSquareName(i)}`);
    const r = Math.floor(i / 8);
    if (c === "b" && r === 0) throw new Error(`Impossible Checkers board: uncrowned black man on ${checkersSquareName(i)}`);
    if (c === "w" && r === 7) throw new Error(`Impossible Checkers board: uncrowned white man on ${checkersSquareName(i)}`);
  }
  return { board, currentPlayer: "black", quietPlies: 0, moveHistory: [] };
}

export function checkersPieces(board: string) {
  let black = 0, white = 0, blackKings = 0, whiteKings = 0;
  for (const c of board) {
    if (c === "b") black++;
    else if (c === "B") { black++; blackKings++; }
    else if (c === "w") white++;
    else if (c === "W") { white++; whiteKings++; }
  }
  return { black, white, kings: { black: blackKings, white: whiteKings } };
}

export function checkersLegalMoves(state: CheckersState): string[] {
  const counts = checkersPieces(state.board);
  if (counts.black === 0 || counts.white === 0 || state.quietPlies >= QUIET_PLY_LIMIT) return [];
  return generateMoves(state.board, state.currentPlayer).map((m) => m.notation);
}

export function checkersOver(state: CheckersState): boolean {
  const counts = checkersPieces(state.board);
  return counts.black === 0 || counts.white === 0 || generateMoves(state.board, state.currentPlayer).length === 0 || state.quietPlies >= QUIET_PLY_LIMIT;
}

/** Parses `"a3-b4"`, `"a3b4"`, `"a3xc5"`, `"a3xc5xe7"` (case-insensitive) against legal moves. */
export function parseCheckersMove(state: CheckersState, input: unknown): { move: CheckersMove; san: string } | { error: string } {
  const legal = checkersLegalMoves(state);
  if (typeof input !== "string") {
    return { error: `Illegal or unreadable move ${JSON.stringify(input)}. Legal moves: ${legal.join(", ")}` };
  }
  const raw = input.trim().toLowerCase();
  let normalized = raw;
  if (!legal.includes(normalized)) {
    const bare = /^([a-h][1-8])\s*([a-h][1-8])$/.exec(raw);
    if (bare) normalized = `${bare[1]}-${bare[2]}`;
  }
  if (!legal.includes(normalized)) {
    const mustCapture = legal.length > 0 && legal[0].includes("x");
    const hint = mustCapture ? " Captures are mandatory." : "";
    return { error: `Illegal or unreadable move ${JSON.stringify(input)}.${hint} Legal moves: ${legal.join(", ")}` };
  }
  return { move: { notation: normalized }, san: normalized };
}

export function checkersBoardText(board: string): string {
  const rows = Array.from({ length: 8 }, (_, r) => `${8 - r} ${[...board.slice(r * 8, r * 8 + 8)].join(" ")}`);
  return [...rows, "  a b c d e f g h"].join("\n");
}

function applyGenerated(state: CheckersState, m: GeneratedMove): CheckersState {
  const cells = [...state.board];
  const start = m.path[0];
  const end = m.path[m.path.length - 1];
  let piece = cells[start];
  cells[start] = ".";
  for (const cap of m.captured) cells[cap] = ".";
  if (m.promotion) piece = piece === "b" ? "B" : "W";
  cells[end] = piece;
  return {
    board: cells.join(""),
    currentPlayer: otherSeat(state.currentPlayer),
    quietPlies: m.capture || m.promotion ? 0 : state.quietPlies + 1,
    moveHistory: [...state.moveHistory, m.notation],
  };
}

export function applyCheckersMove(state: CheckersState, notation: string): CheckersState {
  if (state.quietPlies >= QUIET_PLY_LIMIT) throw new Error(`Checkers game is already drawn on ${state.board}`);
  const found = generateMoves(state.board, state.currentPlayer).find((m) => m.notation === notation);
  if (!found) throw new Error(`Illegal Checkers move ${JSON.stringify(notation)} on ${state.board}`);
  return applyGenerated(state, found);
}

export const checkersProtocol: ProtocolDefinition<CheckersState, CheckersMove> = {
  id: "checkers",
  name: "Checkers",
  initializeState: () => createCheckersState(),

  validateMove(state, move, playerId) {
    if (checkersOver(state)) return { legal: false, messages: ["The game is already over"], violations: ["GAME_OVER"] };
    if (playerId !== state.currentPlayer) return { legal: false, messages: [`It is ${state.currentPlayer}'s move`], violations: ["WRONG_PLAYER"] };
    const parsed = parseCheckersMove(state, move?.notation ?? move);
    return "error" in parsed ? { legal: false, messages: [parsed.error], violations: ["ILLEGAL_MOVE"] } : { legal: true, messages: [], violations: [] };
  },

  applyMove: (state, move) => applyCheckersMove(state, move.notation),

  checkCompletion(state, turns) {
    const statistics = { totalTurns: turns.length, durationMs: 0, players: {} };
    const counts = checkersPieces(state.board);
    if (counts.black === 0 || counts.white === 0) {
      const winner: CheckersSeat = counts.white === 0 ? "black" : "white";
      const loser = otherSeat(winner);
      const result: MatchResult = { outcome: "win", winnerId: winner, loserId: loser, reason: "all pieces captured", scores: { [winner]: 1, [loser]: 0 }, statistics };
      return { complete: true, result };
    }
    if (generateMoves(state.board, state.currentPlayer).length === 0) {
      const winner = otherSeat(state.currentPlayer);
      const loser = state.currentPlayer;
      const result: MatchResult = { outcome: "win", winnerId: winner, loserId: loser, reason: "no legal moves", scores: { [winner]: 1, [loser]: 0 }, statistics };
      return { complete: true, result };
    }
    if (state.quietPlies >= QUIET_PLY_LIMIT) {
      return { complete: true, result: { outcome: "draw", reason: "40-move rule", scores: { black: 0.5, white: 0.5 }, statistics } };
    }
    return { complete: false };
  },

  getNextPlayer: (state) => state.currentPlayer,
  serializeStateForBot: (state) => state,
};

// ---------------------------------------------------------------- house bots

const WIN = 1_000_000;
class OutOfBudget extends Error {}

function evaluateBoard(board: string, who: CheckersSeat): number {
  let score = 0;
  for (let i = 0; i < 64; i++) {
    const c = board[i];
    if (c === ".") continue;
    const r = Math.floor(i / 8);
    const col = i % 8;
    const center = col >= 2 && col <= 5 && r >= 2 && r <= 5 ? 10 : col >= 1 && col <= 6 ? 4 : 0;
    let val = 0;
    if (c === "b") {
      // Men gain value as they advance toward rank 8 (r = 0); guarding home rank 1 (r = 7) is also useful.
      val = 100 + (7 - r) * 6 + center + (r === 7 ? 12 : 0);
    } else if (c === "B") {
      val = 185 + center * 2;
    } else if (c === "w") {
      val = -(100 + r * 6 + center + (r === 0 ? 12 : 0));
    } else if (c === "W") {
      val = -(185 + center * 2);
    }
    score += val;
  }
  return who === "black" ? score : -score;
}

function applyRaw(board: string, m: GeneratedMove): string {
  const cells = [...board];
  const start = m.path[0];
  const end = m.path[m.path.length - 1];
  let piece = cells[start];
  cells[start] = ".";
  for (const cap of m.captured) cells[cap] = ".";
  if (m.promotion) piece = piece === "b" ? "B" : "W";
  cells[end] = piece;
  return cells.join("");
}

function movePriority(m: GeneratedMove): number {
  return m.captured.length * 100 + (m.promotion ? 50 : 0);
}

function bestCheckersMove(state: CheckersState, rng: Rng, maxDepth: number, nodeBudget: number, deadline: number): string {
  const roots = generateMoves(state.board, state.currentPlayer);
  if (roots.length === 1) return roots[0].notation;

  // Shuffle equal-priority moves so ties vary by seed.
  for (let i = roots.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [roots[i], roots[j]] = [roots[j], roots[i]];
  }
  roots.sort((a, b) => movePriority(b) - movePriority(a));

  let nodes = 0;

  const negamax = (board: string, who: CheckersSeat, quietPlies: number, depth: number, alpha: number, beta: number, ply: number): number => {
    if (++nodes > nodeBudget || ((nodes & 1023) === 0 && Date.now() > deadline)) throw new OutOfBudget();
    const moves = generateMoves(board, who);
    if (moves.length === 0) return -WIN + ply;
    if (quietPlies >= QUIET_PLY_LIMIT) return 0;
    // Extend slightly when captures are forced so the search doesn't stop mid-exchange.
    const isForcedCapture = moves[0].capture;
    if (depth <= 0 && (!isForcedCapture || ply >= maxDepth + 4)) return evaluateBoard(board, who);

    const nextDepth = depth > 0 ? depth - 1 : 0;
    const ordered = moves.length > 1 ? [...moves].sort((a, b) => movePriority(b) - movePriority(a)) : moves;
    for (const m of ordered) {
      const nextBoard = applyRaw(board, m);
      const nextQuiet = m.capture || m.promotion ? 0 : quietPlies + 1;
      const s = -negamax(nextBoard, otherSeat(who), nextQuiet, nextDepth, -beta, -alpha, ply + 1);
      if (s >= beta) return s;
      if (s > alpha) alpha = s;
    }
    return alpha;
  };

  let best = roots[0].notation;
  for (let d = 1; d <= maxDepth; d++) {
    let alpha = -Infinity;
    let pick = roots[0].notation;
    try {
      for (const m of roots) {
        const nextBoard = applyRaw(state.board, m);
        const nextQuiet = m.capture || m.promotion ? 0 : state.quietPlies + 1;
        const s = -negamax(nextBoard, otherSeat(state.currentPlayer), nextQuiet, d - 1, -Infinity, -alpha, 1);
        if (s > alpha) {
          alpha = s;
          pick = m.notation;
        }
      }
    } catch (e) {
      if (!(e instanceof OutOfBudget)) throw e;
      break;
    }
    best = pick;
    if (alpha >= WIN - 100) break;
  }
  return best;
}

export type CheckersBot = (state: CheckersState, timeoutMs?: number) => CheckersMove;

export const checkersRandom = (rng: Rng): CheckersBot => (state) => {
  const legal = checkersLegalMoves(state);
  return { notation: legal[Math.floor(rng() * legal.length)] };
};

const CHECKERS_MAX_MS = 1500;

export const checkersMinimax = (depth: number, nodeBudget: number) => (rng: Rng): CheckersBot => (state, timeoutMs = 120_000) => ({
  notation: bestCheckersMove(state, rng, depth, nodeBudget, Date.now() + Math.min(CHECKERS_MAX_MS, timeoutMs / 4)),
});

export const CHECKERS_HOUSE_BOTS = {
  "random-mover": { name: "Random Mover", create: checkersRandom },
  "search-engine": { name: "Minimax", create: checkersMinimax(3, 10_000) },
  "strong-engine": { name: "Deep Minimax", create: checkersMinimax(6, 45_000) },
} as const;

/** A house-bot game for the demo, played the same way every time for a given seed. */
export function playCheckersDemo(id: string, seed: number, black: keyof typeof CHECKERS_HOUSE_BOTS, white: keyof typeof CHECKERS_HOUSE_BOTS) {
  const rng = seededRng(seed);
  const bots = { black: CHECKERS_HOUSE_BOTS[black].create(rng), white: CHECKERS_HOUSE_BOTS[white].create(rng) };
  let state = createCheckersState();
  while (!checkersOver(state) && state.moveHistory.length < 300) {
    state = applyCheckersMove(state, bots[state.currentPlayer](state).notation);
  }
  const { result: r } = checkersProtocol.checkCompletion(state, []);
  return {
    id,
    game: "checkers" as const,
    seed,
    players: { black: { name: CHECKERS_HOUSE_BOTS[black].name }, white: { name: CHECKERS_HOUSE_BOTS[white].name } },
    startPosition: CHECKERS_START,
    moves: state.moveHistory.map((san) => ({ san })),
    result: { winner: r?.outcome === "win" ? (r.winnerId as CheckersSeat) : null, reason: r?.reason ?? "Maximum turn limit reached" },
  };
}
