import type { MatchResult, ProtocolDefinition } from "../match-runner";
import { seededRng, type Rng } from "../house-bots";

/**
 * Battleship for Bot Arena: the first hidden-information game, proving the per-seat view.
 * Seats are `"blue"` (moves first) and `"red"`.
 *
 * 10x10 grid: columns A-J left to right, rows 1-10 top to bottom. Two phases:
 * 1. Placement (plies 0-9, alternating blue/red): each seat places its five classic ships in order
 *    — Carrier (5), Battleship (4), Cruiser (3), Submarine (3), Destroyer (2) — as `"A1H"` (right)
 *    or `"A1V"` (down). In a seat's turn view, the opponent's placements are hidden (`"placed"`).
 * 2. Battle (ply 10+): alternating shots at a coordinate like `"B7"`. Each seat sees its own fleet
 *    and only its shots (`X` hit, `o` miss) plus already-sunk ships on enemy waters. First to sink
 *    all five opponent ships (17 cells) wins.
 */

export type BattleshipSeat = "blue" | "red";

export interface ShipSpec {
  readonly id: "carrier" | "battleship" | "cruiser" | "submarine" | "destroyer";
  readonly name: string;
  readonly code: "C" | "B" | "R" | "S" | "D";
  readonly length: number;
}

export const FLEET: readonly ShipSpec[] = [
  { id: "carrier", name: "Carrier", code: "C", length: 5 },
  { id: "battleship", name: "Battleship", code: "B", length: 4 },
  { id: "cruiser", name: "Cruiser", code: "R", length: 3 },
  { id: "submarine", name: "Submarine", code: "S", length: 3 },
  { id: "destroyer", name: "Destroyer", code: "D", length: 2 },
] as const;

export const BS_SIZE = 10;
export const BS_CELLS = BS_SIZE * BS_SIZE;
export const BS_COLS = "ABCDEFGHIJ";
export const PLACEMENT_PLIES = FLEET.length * 2;
export const BS_START = `${".".repeat(BS_CELLS)}/${".".repeat(BS_CELLS)}`;

export interface PlacedShip {
  id: ShipSpec["id"];
  name: string;
  code: ShipSpec["code"];
  length: number;
  /** Board indices 0..99 occupied by this ship. */
  cells: number[];
}

export interface ShotOutcome {
  by: BattleshipSeat;
  square: string;
  result: "hit" | "miss";
  sunk?: ShipSpec["id"];
}

export interface BattleshipState {
  currentPlayer: BattleshipSeat;
  fleets: Record<BattleshipSeat, PlacedShip[]>;
  /** Shot indices fired BY each seat at the opponent's grid. */
  shots: Record<BattleshipSeat, number[]>;
  lastShot: ShotOutcome | null;
  /** Raw move history: 10 placement moves ("A1H", ...) followed by shots ("B7", ...). */
  moveHistory: string[];
}

export interface BattleshipMove {
  notation: string;
}

const otherSeat = (s: BattleshipSeat): BattleshipSeat => (s === "blue" ? "red" : "blue");

export const bsSquareName = (i: number) => `${BS_COLS[i % BS_SIZE]}${Math.floor(i / BS_SIZE) + 1}`;

export function bsSquareIndex(name: string): number {
  const m = /^([A-J])(10|[1-9])$/i.exec(name);
  if (!m) return -1;
  return (Number(m[2]) - 1) * BS_SIZE + BS_COLS.indexOf(m[1].toUpperCase());
}

/** Cells covered by a ship of `length` placed at `"A1H"` or `"B3V"`, or null if out of bounds. */
export function placementCells(notation: string, length: number): number[] | null {
  const m = /^([A-J])(10|[1-9])([HV])$/i.exec(notation);
  if (!m) return null;
  const col = BS_COLS.indexOf(m[1].toUpperCase());
  const row = Number(m[2]) - 1;
  const horiz = m[3].toUpperCase() === "H";
  if (horiz ? col + length > BS_SIZE : row + length > BS_SIZE) return null;
  const cells: number[] = [];
  for (let k = 0; k < length; k++) cells.push(horiz ? row * BS_SIZE + (col + k) : (row + k) * BS_SIZE + col);
  return cells;
}

export function battleshipPhase(state: BattleshipState): "placement" | "battle" {
  return state.fleets.blue.length < FLEET.length || state.fleets.red.length < FLEET.length ? "placement" : "battle";
}

function isShipSunk(ship: PlacedShip, opponentShots: Set<number>): boolean {
  return ship.cells.every((c) => opponentShots.has(c));
}

export function battleshipWinner(state: BattleshipState): BattleshipSeat | null {
  if (battleshipPhase(state) !== "battle") return null;
  for (const attacker of ["blue", "red"] as const) {
    const defender = otherSeat(attacker);
    const shots = new Set(state.shots[attacker]);
    if (state.fleets[defender].every((ship) => isShipSunk(ship, shots))) return attacker;
  }
  return null;
}

export function createBattleshipState(start?: string): BattleshipState {
  if (start !== undefined && start !== BS_START) {
    throw new Error("Battleship starts from empty waters (default start position only)");
  }
  return {
    currentPlayer: "blue",
    fleets: { blue: [], red: [] },
    shots: { blue: [], red: [] },
    lastShot: null,
    moveHistory: [],
  };
}

export function battleshipLegalMoves(state: BattleshipState): string[] {
  if (battleshipWinner(state)) return [];
  const seat = state.currentPlayer;
  if (battleshipPhase(state) === "placement") {
    const spec = FLEET[state.fleets[seat].length];
    if (!spec) return [];
    const occupied = new Set(state.fleets[seat].flatMap((s) => s.cells));
    const moves: string[] = [];
    for (let r = 0; r < BS_SIZE; r++) {
      for (let c = 0; c < BS_SIZE; c++) {
        const sq = bsSquareName(r * BS_SIZE + c);
        if (c + spec.length <= BS_SIZE) {
          let ok = true;
          for (let k = 0; k < spec.length; k++) if (occupied.has(r * BS_SIZE + c + k)) { ok = false; break; }
          if (ok) moves.push(`${sq}H`);
        }
        if (r + spec.length <= BS_SIZE) {
          let ok = true;
          for (let k = 0; k < spec.length; k++) if (occupied.has((r + k) * BS_SIZE + c)) { ok = false; break; }
          if (ok) moves.push(`${sq}V`);
        }
      }
    }
    return moves;
  }
  const fired = new Set(state.shots[seat]);
  const moves: string[] = [];
  for (let i = 0; i < BS_CELLS; i++) if (!fired.has(i)) moves.push(bsSquareName(i));
  return moves;
}

export function parseBattleshipMove(state: BattleshipState, input: unknown): { move: BattleshipMove; san: string } | { error: string } {
  const legal = battleshipLegalMoves(state);
  if (typeof input !== "string") {
    return { error: `Illegal or unreadable move ${JSON.stringify(input)}. Legal moves: ${legal.slice(0, 12).join(", ")}${legal.length > 12 ? ", ..." : ""}` };
  }
  const phase = battleshipPhase(state);
  const cleaned = input.trim().toUpperCase().replace(/[\s-]+/g, "");
  if (legal.includes(cleaned)) return { move: { notation: cleaned }, san: cleaned };
  const hint = phase === "placement"
    ? ` Place your ${FLEET[state.fleets[state.currentPlayer].length]?.name} (length ${FLEET[state.fleets[state.currentPlayer].length]?.length}) as e.g. "A1H" or "A1V".`
    : ' Fire at an unshot square from "A1" to "J10", e.g. "B7".';
  return { error: `Illegal or unreadable move ${JSON.stringify(input)}.${hint} Legal moves (${legal.length}): ${legal.slice(0, 12).join(", ")}${legal.length > 12 ? ", ..." : ""}` };
}

export function applyBattleshipMove(state: BattleshipState, notation: string): BattleshipState {
  if (battleshipWinner(state)) throw new Error("Battleship game is already over");
  const seat = state.currentPlayer;
  const next = otherSeat(seat);
  const moveHistory = [...state.moveHistory, notation];

  if (battleshipPhase(state) === "placement") {
    const spec = FLEET[state.fleets[seat].length];
    const cells = spec ? placementCells(notation, spec.length) : null;
    const occupied = new Set(state.fleets[seat].flatMap((s) => s.cells));
    if (!spec || !cells || cells.some((c) => occupied.has(c))) {
      throw new Error(`Illegal Battleship placement ${JSON.stringify(notation)} for ${seat}`);
    }
    const placed: PlacedShip = { id: spec.id, name: spec.name, code: spec.code, length: spec.length, cells };
    return {
      ...state,
      currentPlayer: next,
      fleets: { ...state.fleets, [seat]: [...state.fleets[seat], placed] },
      moveHistory,
    };
  }

  const idx = bsSquareIndex(notation);
  if (idx < 0 || state.shots[seat].includes(idx)) {
    throw new Error(`Illegal Battleship shot ${JSON.stringify(notation)} for ${seat}`);
  }
  const newShots = [...state.shots[seat], idx];
  const shotSet = new Set(newShots);
  const hitShip = state.fleets[next].find((s) => s.cells.includes(idx));
  const sunk = hitShip && isShipSunk(hitShip, shotSet) ? hitShip.id : undefined;
  return {
    ...state,
    currentPlayer: next,
    shots: { ...state.shots, [seat]: newShots },
    lastShot: { by: seat, square: bsSquareName(idx), result: hitShip ? "hit" : "miss", ...(sunk ? { sunk } : {}) },
    moveHistory,
  };
}

// ---------------------------------------------------------------- per-seat & spectator views

/** 100-char grid for `seat`'s own waters: ships (C/B/R/S/D), enemy hits (X), enemy misses (o), water (.). */
export function renderOwnGrid(state: BattleshipState, seat: BattleshipSeat): string {
  const cells = Array<string>(BS_CELLS).fill(".");
  for (const ship of state.fleets[seat]) {
    for (const c of ship.cells) cells[c] = ship.code;
  }
  for (const shot of state.shots[otherSeat(seat)]) {
    cells[shot] = cells[shot] === "." ? "o" : "X";
  }
  return cells.join("");
}

/** 100-char target grid for `seat`'s shots at enemy waters: ONLY hits (X), misses (o), and unshot (.). */
export function renderTargetGrid(state: BattleshipState, seat: BattleshipSeat): string {
  const enemy = otherSeat(seat);
  const enemyShipCells = new Set(state.fleets[enemy].flatMap((s) => s.cells));
  const cells = Array<string>(BS_CELLS).fill(".");
  for (const shot of state.shots[seat]) {
    cells[shot] = enemyShipCells.has(shot) ? "X" : "o";
  }
  return cells.join("");
}

/**
 * Position string (201 chars: two 100-char grids joined by "/").
 * - With `seat`: `<yourOwnGrid>/<yourShotsOnEnemyGrid>` (enemy unhit ships are hidden).
 * - Without `seat` (spectator or finished game): `<blueOwnGrid>/<redOwnGrid>` (both fleets visible).
 */
export function battleshipPosition(state: BattleshipState, seat?: string): string {
  if (seat === "blue" || seat === "red") return `${renderOwnGrid(state, seat)}/${renderTargetGrid(state, seat)}`;
  return `${renderOwnGrid(state, "blue")}/${renderOwnGrid(state, "red")}`;
}

function formatGridLines(grid: string): string[] {
  const header = `   ${[...BS_COLS].join(" ")}`;
  const rows = Array.from({ length: BS_SIZE }, (_, r) => `${String(r + 1).padStart(2, " ")} ${[...grid.slice(r * BS_SIZE, (r + 1) * BS_SIZE)].join(" ")}`);
  return [header, ...rows];
}

/** Side-by-side text board: own fleet + target shots for a seat, or both fleets for a spectator. */
export function battleshipBoardText(state: BattleshipState, seat?: string): string {
  const isSeat = seat === "blue" || seat === "red";
  const leftLabel = isSeat ? `YOUR FLEET (${seat})` : "BLUE FLEET";
  const rightLabel = isSeat ? "ENEMY WATERS (your shots)" : "RED FLEET";
  const leftLines = formatGridLines(isSeat ? renderOwnGrid(state, seat) : renderOwnGrid(state, "blue"));
  const rightLines = formatGridLines(isSeat ? renderTargetGrid(state, seat) : renderOwnGrid(state, "red"));
  const title = `${leftLabel.padEnd(28, " ")}${rightLabel}`;
  const body = leftLines.map((l, i) => `${l.padEnd(28, " ")}${rightLines[i]}`);
  return [title, ...body, ...(isSeat && battleshipPhase(state) === "battle" ? [sunkLine(state, seat)] : [])].join("\n");
}

/** The arena announces a sinking, as a player at the table would: "Enemy ships sunk: Destroyer (F9 G9). Still afloat: ..." */
function sunkLine(state: BattleshipState, seat: BattleshipSeat): string {
  const shots = new Set(state.shots[seat]);
  const sunk = state.fleets[otherSeat(seat)].filter((s) => isShipSunk(s, shots));
  const afloat = FLEET.filter((f) => !sunk.some((s) => s.id === f.id));
  return `Enemy ships sunk: ${sunk.map((s) => `${s.name} (${s.cells.map(bsSquareName).join(" ")})`).join(", ") || "none"}. Still afloat: ${afloat.map((f) => `${f.name} (${f.length})`).join(", ") || "none"}.`;
}

/** Redacts opponent placement moves to `"placed"` in a seat's turn view so ship coordinates never leak. */
export function battleshipVisibleHistory(state: BattleshipState, seat?: string): string[] {
  if (seat !== "blue" && seat !== "red") return state.moveHistory;
  return state.moveHistory.map((m, i) => {
    if (i < PLACEMENT_PLIES) {
      const mover: BattleshipSeat = i % 2 === 0 ? "blue" : "red";
      if (mover !== seat) return "placed";
    }
    return m;
  });
}

/** Structured per-seat info: your fleet, sunk enemy ships only, remaining enemy ship lengths, and last shot. */
export function battleshipExtraView(state: BattleshipState, seat?: string): Record<string, unknown> {
  const phase = battleshipPhase(state);
  if (seat === "blue" || seat === "red") {
    const enemy = otherSeat(seat);
    const enemyShots = new Set(state.shots[enemy]);
    const myShots = new Set(state.shots[seat]);
    const nextSpec = phase === "placement" ? FLEET[state.fleets[seat].length] ?? null : null;
    const yourFleet = state.fleets[seat].map((s) => ({
      id: s.id,
      name: s.name,
      length: s.length,
      cells: s.cells.map(bsSquareName),
      sunk: isShipSunk(s, enemyShots),
    }));
    const sunkEnemy = state.fleets[enemy]
      .filter((s) => isShipSunk(s, myShots))
      .map((s) => ({ id: s.id, name: s.name, length: s.length, cells: s.cells.map(bsSquareName) }));
    const sunkIds = new Set(sunkEnemy.map((s) => s.id));
    const opponentShipsRemaining = FLEET.filter((s) => !sunkIds.has(s.id)).map((s) => s.length);
    return {
      phase,
      ...(nextSpec ? { nextShip: { id: nextSpec.id, name: nextSpec.name, length: nextSpec.length } } : {}),
      yourFleet,
      opponentShipsSunk: sunkEnemy,
      opponentShipsRemaining,
      lastShot: state.lastShot,
    };
  }
  const blueShots = new Set(state.shots.blue);
  const redShots = new Set(state.shots.red);
  return {
    phase,
    fleets: {
      blue: state.fleets.blue.map((s) => ({ id: s.id, name: s.name, length: s.length, cells: s.cells.map(bsSquareName), sunk: isShipSunk(s, redShots) })),
      red: state.fleets.red.map((s) => ({ id: s.id, name: s.name, length: s.length, cells: s.cells.map(bsSquareName), sunk: isShipSunk(s, blueShots) })),
    },
    lastShot: state.lastShot,
  };
}

export const battleshipProtocol: ProtocolDefinition<BattleshipState, BattleshipMove> = {
  id: "battleship",
  name: "Battleship",
  initializeState: () => createBattleshipState(),

  validateMove(state, move, playerId) {
    if (battleshipWinner(state)) return { legal: false, messages: ["The game is already over"], violations: ["GAME_OVER"] };
    if (playerId !== state.currentPlayer) return { legal: false, messages: [`It is ${state.currentPlayer}'s move`], violations: ["WRONG_PLAYER"] };
    const parsed = parseBattleshipMove(state, move?.notation ?? move);
    return "error" in parsed ? { legal: false, messages: [parsed.error], violations: ["ILLEGAL_MOVE"] } : { legal: true, messages: [], violations: [] };
  },

  applyMove: (state, move) => applyBattleshipMove(state, move.notation),

  checkCompletion(state, turns) {
    const winner = battleshipWinner(state);
    if (!winner) return { complete: false };
    const loser = otherSeat(winner);
    const statistics = { totalTurns: turns.length, durationMs: 0, players: {} };
    const result: MatchResult = {
      outcome: "win",
      winnerId: winner,
      loserId: loser,
      reason: "all ships sunk",
      scores: { [winner]: 1, [loser]: 0 },
      statistics,
    };
    return { complete: true, result };
  },

  getNextPlayer: (state) => state.currentPlayer,
  serializeStateForBot: (state) => state,
};

// ---------------------------------------------------------------- house bots (strictly per-seat, zero peeking)

/** Strictly filtered view passed to Battleship house bots: contains ZERO unhit opponent ship coordinates. */
export interface BattleshipBotView {
  seat: BattleshipSeat;
  phase: "placement" | "battle";
  nextShipLength: number | null;
  ownCells: Set<number>;
  /** 100-char target grid: only ".", "o" (miss), "X" (hit). */
  targetGrid: string;
  /** Indices belonging to opponent ships already confirmed sunk. */
  sunkCells: Set<number>;
  /** Lengths of opponent ships still afloat. */
  remainingLengths: number[];
  legalMoves: string[];
}

export function buildBattleshipBotView(state: BattleshipState, seat: BattleshipSeat): BattleshipBotView {
  const phase = battleshipPhase(state);
  const enemy = otherSeat(seat);
  const myShots = new Set(state.shots[seat]);
  const sunkShips = state.fleets[enemy].filter((s) => isShipSunk(s, myShots));
  const sunkIds = new Set(sunkShips.map((s) => s.id));
  return {
    seat,
    phase,
    nextShipLength: phase === "placement" ? FLEET[state.fleets[seat].length]?.length ?? null : null,
    ownCells: new Set(state.fleets[seat].flatMap((s) => s.cells)),
    targetGrid: renderTargetGrid(state, seat),
    sunkCells: new Set(sunkShips.flatMap((s) => s.cells)),
    remainingLengths: FLEET.filter((s) => !sunkIds.has(s.id)).map((s) => s.length),
    legalMoves: battleshipLegalMoves(state),
  };
}

const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;

function pickSpreadPlacement(view: BattleshipBotView, rng: Rng): string {
  const len = view.nextShipLength!;
  const nonTouching: string[] = [];
  for (const m of view.legalMoves) {
    const cells = placementCells(m, len)!;
    let touches = false;
    for (const i of cells) {
      const r = Math.floor(i / BS_SIZE), c = i % BS_SIZE;
      for (const [dr, dc] of ORTHO) {
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && rr < BS_SIZE && cc >= 0 && cc < BS_SIZE && view.ownCells.has(rr * BS_SIZE + cc)) {
          touches = true;
          break;
        }
      }
      if (touches) break;
    }
    if (!touches) nonTouching.push(m);
  }
  const pool = nonTouching.length ? nonTouching : view.legalMoves;
  return pool[Math.floor(rng() * pool.length)];
}

export type BattleshipBot = (state: BattleshipState, timeoutMs?: number) => BattleshipMove;

const wrapBot = (decide: (view: BattleshipBotView) => string): BattleshipBot => (state) => ({
  notation: decide(buildBattleshipBotView(state, state.currentPlayer)),
});

export const battleshipRandom = (rng: Rng): BattleshipBot => wrapBot((view) => view.legalMoves[Math.floor(rng() * view.legalMoves.length)]);

/** Hunt & Target: spreads fleet, follows active unsunk hits (inline first), and hunts on checkerboard parity. */
export const battleshipHuntTarget = (rng: Rng): BattleshipBot => wrapBot((view) => {
  if (view.phase === "placement") return pickSpreadPlacement(view, rng);
  const grid = view.targetGrid;
  const activeHits: number[] = [];
  for (let i = 0; i < BS_CELLS; i++) if (grid[i] === "X" && !view.sunkCells.has(i)) activeHits.push(i);

  if (activeHits.length > 0) {
    const inline: number[] = [];
    const adjacent: number[] = [];
    const hitSet = new Set(activeHits);
    for (const h of activeHits) {
      const r = Math.floor(h / BS_SIZE), c = h % BS_SIZE;
      for (const [dr, dc] of ORTHO) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= BS_SIZE || nc < 0 || nc >= BS_SIZE) continue;
        const ni = nr * BS_SIZE + nc;
        if (grid[ni] !== ".") continue;
        // Prefer continuing a line of 2+ active hits in the same axis.
        const br = r - dr, bc = c - dc;
        if (br >= 0 && br < BS_SIZE && bc >= 0 && bc < BS_SIZE && hitSet.has(br * BS_SIZE + bc)) {
          inline.push(ni);
        } else {
          adjacent.push(ni);
        }
      }
    }
    const pool = inline.length ? inline : adjacent;
    if (pool.length) return bsSquareName(pool[Math.floor(rng() * pool.length)]);
  }

  // Hunt on checkerboard parity (smallest ship has length >= 2).
  const parity = view.legalMoves.filter((sq) => {
    const i = bsSquareIndex(sq);
    return ((Math.floor(i / BS_SIZE) + (i % BS_SIZE)) & 1) === 0;
  });
  const pool = parity.length ? parity : view.legalMoves;
  return pool[Math.floor(rng() * pool.length)];
});

/**
 * Probability Density: counts every valid placement of every remaining unsunk ship length on the
 * target grid, weighting placements that cover active unsunk hits, and fires at the highest-density square.
 */
export const battleshipProbability = (rng: Rng): BattleshipBot => wrapBot((view) => {
  if (view.phase === "placement") return pickSpreadPlacement(view, rng);
  const grid = view.targetGrid;
  const activeHits = new Set<number>();
  for (let i = 0; i < BS_CELLS; i++) if (grid[i] === "X" && !view.sunkCells.has(i)) activeHits.add(i);

  const weights = new Float64Array(BS_CELLS);
  const hasHits = activeHits.size > 0;

  for (const len of view.remainingLengths) {
    for (let horiz = 0; horiz < 2; horiz++) {
      const maxR = horiz ? BS_SIZE : BS_SIZE - len + 1;
      const maxC = horiz ? BS_SIZE - len + 1 : BS_SIZE;
      for (let r = 0; r < maxR; r++) {
        for (let c = 0; c < maxC; c++) {
          let blocked = false;
          let hitsCovered = 0;
          for (let k = 0; k < len; k++) {
            const idx = horiz ? r * BS_SIZE + (c + k) : (r + k) * BS_SIZE + c;
            if (grid[idx] === "o" || view.sunkCells.has(idx)) { blocked = true; break; }
            if (activeHits.has(idx)) hitsCovered++;
          }
          if (blocked) continue;
          if (hasHits && hitsCovered === 0) continue;
          const w = hasHits ? Math.pow(12, Math.min(hitsCovered, 4)) : 1;
          for (let k = 0; k < len; k++) {
            const idx = horiz ? r * BS_SIZE + (c + k) : (r + k) * BS_SIZE + c;
            if (grid[idx] === ".") weights[idx] += w;
          }
        }
      }
    }
  }

  let bestW = -1;
  let bestSquares: string[] = [];
  for (const sq of view.legalMoves) {
    const w = weights[bsSquareIndex(sq)];
    if (w > bestW) {
      bestW = w;
      bestSquares = [sq];
    } else if (w === bestW) {
      bestSquares.push(sq);
    }
  }
  return bestSquares[Math.floor(rng() * bestSquares.length)];
});

export const BATTLESHIP_HOUSE_BOTS = {
  "random-mover": { name: "Random Mover", create: battleshipRandom },
  "search-engine": { name: "Hunt & Target", create: battleshipHuntTarget },
  "strong-engine": { name: "Probability Density", create: battleshipProbability },
} as const;

/** A house-bot game for the demo, played the same way every time for a given seed. */
export function playBattleshipDemo(id: string, seed: number, blue: keyof typeof BATTLESHIP_HOUSE_BOTS, red: keyof typeof BATTLESHIP_HOUSE_BOTS) {
  const rng = seededRng(seed);
  const bots = { blue: BATTLESHIP_HOUSE_BOTS[blue].create(rng), red: BATTLESHIP_HOUSE_BOTS[red].create(rng) };
  let state = createBattleshipState();
  while (!battleshipWinner(state) && state.moveHistory.length < 220) {
    state = applyBattleshipMove(state, bots[state.currentPlayer](state).notation);
  }
  const { result: r } = battleshipProtocol.checkCompletion(state, []);
  return {
    id,
    game: "battleship" as const,
    seed,
    players: { blue: { name: BATTLESHIP_HOUSE_BOTS[blue].name }, red: { name: BATTLESHIP_HOUSE_BOTS[red].name } },
    startPosition: BS_START,
    moves: state.moveHistory.map((san) => ({ san })),
    result: { winner: r?.outcome === "win" ? (r.winnerId as BattleshipSeat) : null, reason: r?.reason ?? "" },
  };
}
