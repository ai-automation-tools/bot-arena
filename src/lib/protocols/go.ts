import type { MatchResult, ProtocolDefinition } from "../match-runner";
import { seededRng, type Rng } from "../house-bots";

/**
 * Go on a 9x9 board for Bot Arena (Tromp-Taylor / Chinese area rules). Seats are `"black"` (moves first)
 * and `"white"`.
 *
 * Columns are a-h and j (skipping i, standard Go coordinates) left to right; rows are 9-1 top to bottom.
 * Index 0 is a9 (top left), index 40 is e5 (centre), index 80 is j1 (bottom right). Suicide is illegal,
 * positional superko forbids recreating any earlier board state, `"pass"` is always legal, and two passes
 * in a row end the game. Scoring is area (stones + surrounded empty intersections) with 7.5 komi for white,
 * so every finished game has a winner.
 */

export type GoSeat = "black" | "white";
type Stone = "B" | "W";

export interface GoState {
  /** 81 intersections in reading order (a9 to j1): ".", "B", or "W". */
  board: string;
  currentPlayer: GoSeat;
  /** Consecutive passes (0, 1, or 2; game ends at 2). */
  consecutivePasses: number;
  /** Every board string seen so far, for positional superko. */
  seenBoards: string[];
  /** Captured enemy stones per seat (informational; area scoring counts board stones + territory). */
  captures: { black: number; white: number };
  /** Moves played so far, e.g. ["e5", "c3", "pass", "pass"]. */
  moveHistory: string[];
}

export interface GoMove {
  /** Lowercase coordinate like "e5", or "pass". */
  point: string;
}

export const GO_SIZE = 9;
export const GO_CELLS = GO_SIZE * GO_SIZE;
export const GO_KOMI = 7.5;
export const GO_START = ".".repeat(GO_CELLS);
export const GO_COLS = "abcdefghj";

const STONE: Record<GoSeat, Stone> = { black: "B", white: "W" };
const otherStone = (s: Stone): Stone => (s === "B" ? "W" : "B");
const otherSeat = (s: GoSeat): GoSeat => (s === "black" ? "white" : "black");

export const goPointName = (i: number) => `${GO_COLS[i % GO_SIZE]}${GO_SIZE - Math.floor(i / GO_SIZE)}`;
export const goPointIndex = (name: string): number => {
  if (name.length !== 2) return -1;
  const col = GO_COLS.indexOf(name[0]);
  const rowNum = Number(name[1]);
  if (col < 0 || !Number.isInteger(rowNum) || rowNum < 1 || rowNum > GO_SIZE) return -1;
  return (GO_SIZE - rowNum) * GO_SIZE + col;
};

const NEIGHBORS: number[][] = Array.from({ length: GO_CELLS }, (_, i) => {
  const r = Math.floor(i / GO_SIZE);
  const c = i % GO_SIZE;
  const n: number[] = [];
  if (r > 0) n.push(i - GO_SIZE);
  if (r < GO_SIZE - 1) n.push(i + GO_SIZE);
  if (c > 0) n.push(i - 1);
  if (c < GO_SIZE - 1) n.push(i + 1);
  return n;
});

const DIAGONALS: number[][] = Array.from({ length: GO_CELLS }, (_, i) => {
  const r = Math.floor(i / GO_SIZE);
  const c = i % GO_SIZE;
  const d: number[] = [];
  for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    const rr = r + dr, cc = c + dc;
    if (rr >= 0 && rr < GO_SIZE && cc >= 0 && cc < GO_SIZE) d.push(rr * GO_SIZE + cc);
  }
  return d;
});

function groupInfo(cells: ArrayLike<string>, start: number): { stones: number[]; liberties: number } {
  const color = cells[start];
  const seen = new Uint8Array(GO_CELLS);
  const libSeen = new Uint8Array(GO_CELLS);
  const stack = [start];
  seen[start] = 1;
  const stones: number[] = [];
  let liberties = 0;

  while (stack.length) {
    const cur = stack.pop()!;
    stones.push(cur);
    for (const nb of NEIGHBORS[cur]) {
      const v = cells[nb];
      if (v === ".") {
        if (!libSeen[nb]) {
          libSeen[nb] = 1;
          liberties++;
        }
      } else if (v === color && !seen[nb]) {
        seen[nb] = 1;
        stack.push(nb);
      }
    }
  }
  return { stones, liberties };
}

/** Tries placing `me` at `i`. Returns the next board and captures, or null if occupied, suicide, or positional superko. */
function tryPlace(board: string, i: number, me: Stone, seen: Set<string>): { board: string; captured: number } | null {
  if (board[i] !== ".") return null;
  const them = otherStone(me);
  const cells = [...board];
  cells[i] = me;

  let captured = 0;
  for (const nb of NEIGHBORS[i]) {
    if (cells[nb] !== them) continue;
    const g = groupInfo(cells, nb);
    if (g.liberties === 0) {
      for (const s of g.stones) cells[s] = ".";
      captured += g.stones.length;
    }
  }

  // Suicide is forbidden.
  if (groupInfo(cells, i).liberties === 0) return null;

  const nextBoard = cells.join("");
  if (seen.has(nextBoard)) return null;
  return { board: nextBoard, captured };
}

export function createGoState(board = GO_START): GoState {
  if (!/^[.BW]{81}$/.test(board)) {
    throw new Error('Bad Go board: 81 cells of ".", "B" or "W", a9 to j1 in reading order');
  }
  const checked = new Uint8Array(GO_CELLS);
  for (let i = 0; i < GO_CELLS; i++) {
    if (board[i] === "." || checked[i]) continue;
    const g = groupInfo(board, i);
    for (const s of g.stones) checked[s] = 1;
    if (g.liberties === 0) {
      throw new Error(`Impossible Go board: stone group at ${goPointName(i)} has no liberties`);
    }
  }
  return {
    board,
    currentPlayer: "black",
    consecutivePasses: 0,
    seenBoards: [board],
    captures: { black: 0, white: 0 },
    moveHistory: [],
  };
}

export const goOver = (state: GoState) => state.consecutivePasses >= 2;

/** Area score: each stone plus every empty region bounded solely by that colour, plus 7.5 komi for white. */
export function goScore(board: string): { black: number; white: number; komi: number } {
  let black = 0;
  let white = 0;
  const visited = new Uint8Array(GO_CELLS);

  for (let i = 0; i < GO_CELLS; i++) {
    const c = board[i];
    if (c === "B") black++;
    else if (c === "W") white++;
    else if (!visited[i]) {
      const stack = [i];
      visited[i] = 1;
      let size = 0;
      let touchesB = false;
      let touchesW = false;
      while (stack.length) {
        const cur = stack.pop()!;
        size++;
        for (const nb of NEIGHBORS[cur]) {
          const v = board[nb];
          if (v === "B") touchesB = true;
          else if (v === "W") touchesW = true;
          else if (!visited[nb]) {
            visited[nb] = 1;
            stack.push(nb);
          }
        }
      }
      if (touchesB && !touchesW) black += size;
      else if (touchesW && !touchesB) white += size;
    }
  }
  return { black, white: white + GO_KOMI, komi: GO_KOMI };
}

export function goLegalMoves(state: GoState): string[] {
  if (goOver(state)) return [];
  const me = STONE[state.currentPlayer];
  const seen = new Set(state.seenBoards);
  const moves: string[] = [];
  for (let i = 0; i < GO_CELLS; i++) {
    if (state.board[i] === "." && tryPlace(state.board, i, me, seen)) moves.push(goPointName(i));
  }
  moves.push("pass");
  return moves;
}

/** Parses `"e5"`, `"E5"` or `"pass"` against legal moves (note: Go columns skip `i`: `a-h`, `j`). */
export function parseGoMove(state: GoState, input: unknown): { move: GoMove; san: string } | { error: string } {
  const legal = goLegalMoves(state);
  const raw = typeof input === "string" ? input.trim().toLowerCase() : "";
  if (legal.includes(raw)) return { move: { point: raw }, san: raw };
  const skipIHint = /^i[1-9]$/.test(raw) ? ' Go columns skip "i" (use a-h and j).' : "";
  return { error: `Illegal or unreadable move ${JSON.stringify(input)}.${skipIHint} Legal moves: ${legal.join(", ")}` };
}

export function goBoardText(board: string): string {
  const rows = Array.from({ length: GO_SIZE }, (_, r) => `${GO_SIZE - r} ${[...board.slice(r * GO_SIZE, (r + 1) * GO_SIZE)].join(" ")}`);
  return [`  ${[...GO_COLS].join(" ")}`, ...rows].join("\n");
}

export function applyGoMove(state: GoState, point: string): GoState {
  if (goOver(state)) throw new Error("Go game is already over");
  const next = otherSeat(state.currentPlayer);
  const moveHistory = [...state.moveHistory, point];
  if (point === "pass") {
    return {
      ...state,
      currentPlayer: next,
      consecutivePasses: state.consecutivePasses + 1,
      moveHistory,
    };
  }
  const idx = goPointIndex(point);
  if (idx < 0) throw new Error(`Illegal Go move ${JSON.stringify(point)}`);
  const placed = tryPlace(state.board, idx, STONE[state.currentPlayer], new Set(state.seenBoards));
  if (!placed) throw new Error(`Illegal Go move ${JSON.stringify(point)} on ${state.board}`);
  return {
    board: placed.board,
    currentPlayer: next,
    consecutivePasses: 0,
    seenBoards: [...state.seenBoards, placed.board],
    captures: {
      black: state.captures.black + (state.currentPlayer === "black" ? placed.captured : 0),
      white: state.captures.white + (state.currentPlayer === "white" ? placed.captured : 0),
    },
    moveHistory,
  };
}

export const goProtocol: ProtocolDefinition<GoState, GoMove> = {
  id: "go",
  name: "Go (9x9)",
  initializeState: () => createGoState(),

  validateMove(state, move, playerId) {
    if (goOver(state)) return { legal: false, messages: ["The game is already over"], violations: ["GAME_OVER"] };
    if (playerId !== state.currentPlayer) return { legal: false, messages: [`It is ${state.currentPlayer}'s move`], violations: ["WRONG_PLAYER"] };
    const parsed = parseGoMove(state, move?.point ?? move);
    return "error" in parsed ? { legal: false, messages: [parsed.error], violations: ["ILLEGAL_MOVE"] } : { legal: true, messages: [], violations: [] };
  },

  applyMove: (state, move) => applyGoMove(state, move.point),

  checkCompletion(state, turns) {
    if (!goOver(state)) return { complete: false };
    const statistics = { totalTurns: turns.length, durationMs: 0, players: {} };
    const { black, white, komi } = goScore(state.board);
    const [winner, loser] = black > white ? ["black", "white"] : ["white", "black"];
    const result: MatchResult = {
      outcome: "win",
      winnerId: winner,
      loserId: loser,
      reason: `area score, ${Math.max(black, white)} to ${Math.min(black, white)} (${komi} komi)`,
      scores: { [winner]: 1, [loser]: 0 },
      statistics,
    };
    return { complete: true, result };
  },

  getNextPlayer: (state) => state.currentPlayer,
  serializeStateForBot: (state) => state,
};

// ---------------------------------------------------------------- house bots

/** True when `i` looks like a single-point eye for `me` (so a bot shouldn't fill it). */
export function isOwnEye(cells: ArrayLike<string>, i: number, me: Stone): boolean {
  if (cells[i] !== ".") return false;
  for (const nb of NEIGHBORS[i]) if (cells[nb] !== me) return false;
  const them = otherStone(me);
  let enemyDiags = 0;
  for (const d of DIAGONALS[i]) if (cells[d] === them) enemyDiags++;
  return NEIGHBORS[i].length < 4 ? enemyDiags === 0 : enemyDiags <= 1;
}

// Prefer 3rd/4th line and star points in the opening; avoid playing on the edge for no reason.
const POS_BONUS = Array.from({ length: GO_CELLS }, (_, i) => {
  const r = Math.floor(i / GO_SIZE), c = i % GO_SIZE;
  const dr = Math.min(r, GO_SIZE - 1 - r);
  const dc = Math.min(c, GO_SIZE - 1 - c);
  const line = Math.min(dr, dc);
  if ((r === 2 || r === 6) && (c === 2 || c === 6)) return 8; // 3-3 / star-adjacent corners on 9x9
  if (r === 4 && c === 4) return 9; // tengen
  if (line === 0) return -3;
  if (line === 1) return 2;
  return 6;
});

function tacticalScore(state: GoState, idx: number, placed: { board: string; captured: number }): number {
  const me = STONE[state.currentPlayer];
  const them = otherStone(me);
  let score = placed.captured * 35;

  // Saving an adjacent friendly group that was in atari.
  let saved = 0;
  for (const nb of NEIGHBORS[idx]) {
    if (state.board[nb] === me && groupInfo(state.board, nb).liberties === 1) {
      saved += groupInfo(state.board, nb).stones.length;
    }
  }
  const ownAfter = groupInfo(placed.board, idx);
  if (saved > 0 && ownAfter.liberties >= 2) score += saved * 28;
  if (ownAfter.liberties === 1 && placed.captured === 0) score -= 24; // self-atari

  // Putting an opponent group into atari.
  const atariSeen = new Uint8Array(GO_CELLS);
  for (const nb of NEIGHBORS[idx]) {
    if (placed.board[nb] === them && !atariSeen[nb]) {
      const g = groupInfo(placed.board, nb);
      for (const s of g.stones) atariSeen[s] = 1;
      if (g.liberties === 1) score += g.stones.length * 14;
    }
  }

  // Area score improvement.
  const cur = goScore(state.board);
  const nxt = goScore(placed.board);
  const curDiff = state.currentPlayer === "black" ? cur.black - cur.white : cur.white - cur.black;
  const nxtDiff = state.currentPlayer === "black" ? nxt.black - nxt.white : nxt.white - nxt.black;
  score += (nxtDiff - curDiff) * 5;

  // Opening positional bias, fading as the board fills.
  const stones = [...state.board].filter((c) => c !== ".").length;
  const openingWeight = Math.max(0, 1 - stones / 50);
  score += POS_BONUS[idx] * openingWeight;

  // Mild preference for playing near existing stones once the board has stones.
  if (stones > 0) {
    let touches = false;
    for (const nb of NEIGHBORS[idx]) if (state.board[nb] !== ".") touches = true;
    for (const d of DIAGONALS[idx]) if (state.board[d] !== ".") touches = true;
    if (touches) score += 2;
  }

  return score;
}

export type GoBot = (state: GoState, timeoutMs?: number) => GoMove;

export const goRandom = (rng: Rng): GoBot => (state) => {
  const me = STONE[state.currentPlayer];
  const seen = new Set(state.seenBoards);
  const pool: number[] = [];
  for (let i = 0; i < GO_CELLS; i++) {
    if (state.board[i] === "." && !isOwnEye(state.board, i, me) && tryPlace(state.board, i, me, seen)) pool.push(i);
  }
  if (!pool.length) return { point: "pass" };
  return { point: goPointName(pool[Math.floor(rng() * pool.length)]) };
};

export const goTactical = (rng: Rng): GoBot => (state) => {
  const me = STONE[state.currentPlayer];
  const seen = new Set(state.seenBoards);
  const cur = goScore(state.board);
  const curDiff = state.currentPlayer === "black" ? cur.black - cur.white : cur.white - cur.black;

  let bestScore = -Infinity;
  let bestMoves: string[] = [];

  for (let i = 0; i < GO_CELLS; i++) {
    if (state.board[i] !== "." || isOwnEye(state.board, i, me)) continue;
    const placed = tryPlace(state.board, i, me, seen);
    if (!placed) continue;
    const s = tacticalScore(state, i, placed);
    if (s > bestScore + 1e-6) {
      bestScore = s;
      bestMoves = [goPointName(i)];
    } else if (Math.abs(s - bestScore) <= 1e-6) {
      bestMoves.push(goPointName(i));
    }
  }

  // Pass when no non-eye move exists, or when the opponent passed and we're already ahead with no strong gain.
  if (!bestMoves.length) return { point: "pass" };
  if (state.consecutivePasses === 1 && curDiff > 0 && bestScore < 4) return { point: "pass" };
  if (bestScore < -15) return { point: "pass" };
  return { point: bestMoves[Math.floor(rng() * bestMoves.length)] };
};

const GO_MAX_MS = 1400;

/** Zero-allocation playout on an Int8Array (0=empty, 1=B, 2=W). Returns 1 if `rootSeat` wins else 0. */
function runPlayout(startBoard: string, startSeat: GoSeat, rootSeat: GoSeat, startPasses: number, rng: Rng): number {
  const cells = new Int8Array(GO_CELLS);
  for (let i = 0; i < GO_CELLS; i++) {
    const ch = startBoard[i];
    cells[i] = ch === "B" ? 1 : ch === "W" ? 2 : 0;
  }
  const seen = new Uint8Array(GO_CELLS);
  const stack = new Int32Array(GO_CELLS);
  const group = new Int32Array(GO_CELLS);
  const order = new Int32Array(GO_CELLS);
  for (let i = 0; i < GO_CELLS; i++) order[i] = i;

  let mark = 0;
  const hasLibertyOrGroup = (start: number, color: number): { len: number; hasLib: boolean } => {
    mark++;
    if (mark === 255) { seen.fill(0); mark = 1; }
    let sp = 0, len = 0;
    stack[sp++] = start;
    seen[start] = mark;
    let hasLib = false;
    while (sp > 0) {
      const cur = stack[--sp];
      group[len++] = cur;
      const nbs = NEIGHBORS[cur];
      for (let k = 0; k < nbs.length; k++) {
        const nb = nbs[k];
        const v = cells[nb];
        if (v === 0) hasLib = true;
        else if (v === color && seen[nb] !== mark) {
          seen[nb] = mark;
          stack[sp++] = nb;
        }
      }
    }
    return { len, hasLib };
  };

  const isEyeFast = (idx: number, me: number, them: number): boolean => {
    const nbs = NEIGHBORS[idx];
    for (let k = 0; k < nbs.length; k++) if (cells[nbs[k]] !== me) return false;
    const diags = DIAGONALS[idx];
    let enemy = 0;
    for (let k = 0; k < diags.length; k++) if (cells[diags[k]] === them) enemy++;
    return nbs.length < 4 ? enemy === 0 : enemy <= 1;
  };

  let seat = startSeat === "black" ? 1 : 2;
  let passes = startPasses;
  let koPoint = -1;

  for (let ply = 0; ply < 85 && passes < 2; ply++) {
    const me = seat;
    const them = me === 1 ? 2 : 1;
    let played = false;

    for (let k = GO_CELLS - 1; k >= 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      const idx = order[j];
      order[j] = order[k];
      order[k] = idx;
      if (cells[idx] !== 0 || idx === koPoint || isEyeFast(idx, me, them)) continue;

      cells[idx] = me;
      let capturedCount = 0;
      let lastCaptured = -1;
      const nbs = NEIGHBORS[idx];
      for (let n = 0; n < nbs.length; n++) {
        const nb = nbs[n];
        if (cells[nb] !== them) continue;
        const g = hasLibertyOrGroup(nb, them);
        if (!g.hasLib) {
          for (let s = 0; s < g.len; s++) cells[group[s]] = 0;
          capturedCount += g.len;
          lastCaptured = group[0];
        }
      }
      const own = hasLibertyOrGroup(idx, me);
      if (!own.hasLib) {
        cells[idx] = 0;
        continue;
      }
      // Simple ko point when a single stone captures a single stone and sits in atari itself.
      if (capturedCount === 1 && own.len === 1) {
        let libs = 0;
        for (let n = 0; n < nbs.length; n++) if (cells[nbs[n]] === 0) libs++;
        koPoint = libs === 1 ? lastCaptured : -1;
      } else {
        koPoint = -1;
      }
      passes = 0;
      played = true;
      break;
    }

    if (!played) {
      passes++;
      koPoint = -1;
    }
    seat = them;
  }

  // Fast area score on Int8Array.
  let black = 0, white = 0;
  mark++;
  if (mark === 255) { seen.fill(0); mark = 1; }
  for (let i = 0; i < GO_CELLS; i++) {
    const v = cells[i];
    if (v === 1) black++;
    else if (v === 2) white++;
    else if (seen[i] !== mark) {
      let sp = 0, size = 0;
      let tb = false, tw = false;
      stack[sp++] = i;
      seen[i] = mark;
      while (sp > 0) {
        const cur = stack[--sp];
        size++;
        const nbs = NEIGHBORS[cur];
        for (let k = 0; k < nbs.length; k++) {
          const nb = nbs[k];
          const nv = cells[nb];
          if (nv === 1) tb = true;
          else if (nv === 2) tw = true;
          else if (seen[nb] !== mark) {
            seen[nb] = mark;
            stack[sp++] = nb;
          }
        }
      }
      if (tb && !tw) black += size;
      else if (tw && !tb) white += size;
    }
  }
  const blackWins = black > white + GO_KOMI;
  return (rootSeat === "black" ? blackWins : !blackWins) ? 1 : 0;
}

/**
 * Seeded UCB1 Monte Carlo search over the top tactical candidates plus `"pass"`. Runs a fixed rollout
 * budget (capped at 1.4s / a quarter of the clock) so the same seed plays the same move anywhere.
 */
export const goMonteCarlo = (rolloutBudget: number, maxCandidates = 8) => (rng: Rng): GoBot => (state, timeoutMs = 120_000) => {
  const me = STONE[state.currentPlayer];
  const seen = new Set(state.seenBoards);
  const deadline = Date.now() + Math.min(GO_MAX_MS, timeoutMs / 4);

  const scored: { point: string; board: string; score: number; passes: number }[] = [];
  for (let i = 0; i < GO_CELLS; i++) {
    if (state.board[i] !== "." || isOwnEye(state.board, i, me)) continue;
    const placed = tryPlace(state.board, i, me, seen);
    if (!placed) continue;
    scored.push({ point: goPointName(i), board: placed.board, score: tacticalScore(state, i, placed), passes: 0 });
  }
  if (!scored.length) return { point: "pass" };

  // Shuffle before sorting so ties break by seed.
  for (let i = scored.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [scored[i], scored[j]] = [scored[j], scored[i]];
  }
  scored.sort((a, b) => b.score - a.score);
  const candidates = scored.slice(0, maxCandidates);

  // If the opponent passed and we're already ahead with no strong tactical gain, pass cleanly.
  const cur = goScore(state.board);
  const curDiff = state.currentPlayer === "black" ? cur.black - cur.white : cur.white - cur.black;
  if (state.consecutivePasses === 1 && curDiff > 0 && candidates[0].score < 6) return { point: "pass" };

  const stoneCount = [...state.board].filter((c) => c !== ".").length;
  if (state.consecutivePasses === 1 || stoneCount >= 40) {
    candidates.push({ point: "pass", board: state.board, score: -5, passes: state.consecutivePasses + 1 });
  }

  // Seed each candidate with a tactical prior (6 pseudo-visits) so rollouts decide close moves without blundering captures.
  const wins = new Float64Array(candidates.length);
  const visits = new Float64Array(candidates.length);
  for (let c = 0; c < candidates.length; c++) {
    const prior = 1 / (1 + Math.exp(-candidates[c].score / 40));
    wins[c] = prior * 6;
    visits[c] = 6;
  }

  const nextSeat = otherSeat(state.currentPlayer);
  let total = candidates.length * 6;
  for (let r = 0; r < rolloutBudget; r++) {
    if ((r & 15) === 15 && Date.now() > deadline) break;
    let pick = 0;
    if (r < candidates.length) {
      pick = r;
    } else {
      let bestUcb = -Infinity;
      const lnTotal = Math.log(total);
      for (let c = 0; c < candidates.length; c++) {
        const ucb = wins[c] / visits[c] + 0.65 * Math.sqrt(lnTotal / visits[c]);
        if (ucb > bestUcb) {
          bestUcb = ucb;
          pick = c;
        }
      }
    }
    const cand = candidates[pick];
    const w = cand.passes >= 2
      ? (() => {
          const sc = goScore(cand.board);
          const bWin = sc.black > sc.white;
          return (state.currentPlayer === "black" ? bWin : !bWin) ? 1 : 0;
        })()
      : runPlayout(cand.board, nextSeat, state.currentPlayer, cand.passes, rng);
    wins[pick] += w;
    visits[pick]++;
    total++;
  }

  let bestIdx = 0;
  let bestRate = -1;
  for (let c = 0; c < candidates.length; c++) {
    const rate = wins[c] / visits[c];
    if (rate > bestRate || (rate === bestRate && visits[c] > visits[bestIdx])) {
      bestRate = rate;
      bestIdx = c;
    }
  }
  return { point: candidates[bestIdx].point };
};

export const GO_HOUSE_BOTS = {
  "random-mover": { name: "Random Mover", create: goRandom },
  "search-engine": { name: "Tactical Bot", create: goTactical },
  "strong-engine": { name: "Monte Carlo", create: goMonteCarlo(80) },
} as const;

/** A house-bot game for the demo, played the same way every time for a given seed. */
export function playGoDemo(id: string, seed: number, black: keyof typeof GO_HOUSE_BOTS, white: keyof typeof GO_HOUSE_BOTS) {
  const rng = seededRng(seed);
  const bots = { black: GO_HOUSE_BOTS[black].create(rng), white: GO_HOUSE_BOTS[white].create(rng) };
  let state = createGoState();
  while (!goOver(state) && state.moveHistory.length < 200) {
    state = applyGoMove(state, bots[state.currentPlayer](state).point);
  }
  const { result: r } = goProtocol.checkCompletion(state, []);
  return {
    id,
    game: "go" as const,
    seed,
    players: { black: { name: GO_HOUSE_BOTS[black].name }, white: { name: GO_HOUSE_BOTS[white].name } },
    startPosition: GO_START,
    moves: state.moveHistory.map((san) => ({ san })),
    result: { winner: r?.outcome === "win" ? (r.winnerId as GoSeat) : null, reason: r?.reason ?? "Maximum turn limit reached" },
  };
}
