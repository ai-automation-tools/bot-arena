import type { MatchResult, ProtocolDefinition } from "../match-runner";
import { seededRng, type Rng } from "../house-bots";

/**
 * Liar's Dice for two. Seats are `"p1"` (opens round 1) and `"p2"`.
 *
 * Each seat starts with five dice. Every round both roll in secret, then take turns: raise the bid
 * (`"3x5"`: at least three fives among ALL dice in play) or call `"liar"`. Ones are wild, so they count
 * towards any face; a bid on ones counts only ones. A raise names more dice of any face, or the same number
 * of a higher face. On `"liar"` both hands are shown: if the bid holds the challenger loses a die, if not the
 * bidder does. The loser of the round opens the next, and a seat with no dice left loses the match.
 *
 * Every roll comes from the match seed and round number, so a match replays identically from its
 * startPosition. A seat's turn view hides the seed and the other seat's dice until the match finishes.
 */

export type LiarsDiceSeat = "p1" | "p2";
export const START_DICE = 5;
export const FACES = 6;

export interface Bid {
  by: LiarsDiceSeat;
  count: number;
  face: number;
}

/** A finished round. Both hands were shown at the challenge, so all of it is public. */
export interface RoundSummary {
  round: number;
  bid: Bid;
  challenger: LiarsDiceSeat;
  /** How many dice really matched the bid, wild ones included. */
  actual: number;
  loser: LiarsDiceSeat;
  dice: Record<LiarsDiceSeat, number[]>;
}

export interface LiarsDiceState {
  seed: number;
  round: number;
  currentPlayer: LiarsDiceSeat;
  /** This round's dice, sorted. Their number is how many the seat has left. */
  dice: Record<LiarsDiceSeat, number[]>;
  /** This round's bids, oldest first. */
  bids: Bid[];
  lastRound: RoundSummary | null;
  finished: boolean;
  moveHistory: string[];
}

export interface LiarsDiceMove {
  notation: string;
}

const otherSeat = (s: LiarsDiceSeat): LiarsDiceSeat => (s === "p1" ? "p2" : "p1");
const isSeat = (s?: string): s is LiarsDiceSeat => s === "p1" || s === "p2";
const diceInPlay = (s: LiarsDiceState) => s.dice.p1.length + s.dice.p2.length;

/** Dice that count towards a bid on `face`: that face plus the wild ones. */
export const countMatches = (dice: readonly number[], face: number) => dice.filter((d) => d === face || d === 1).length;

function deal(seed: number, round: number, counts: Record<LiarsDiceSeat, number>, opener: LiarsDiceSeat, lastRound: RoundSummary | null, moveHistory: string[]): LiarsDiceState {
  const rng = seededRng((seed ^ Math.imul(round, 0x9e3779b1)) >>> 0);
  const roll = (n: number) => Array.from({ length: n }, () => 1 + Math.floor(rng() * FACES)).sort((a, b) => a - b);
  const p1 = roll(counts.p1);
  return { seed, round, currentPlayer: opener, dice: { p1, p2: roll(counts.p2) }, bids: [], lastRound, finished: false, moveHistory };
}

/** No start position rolls a random seed; otherwise "42", "seed=42" or a saved startPosition (JSON with its seed). */
export function createLiarsDiceState(start?: string): LiarsDiceState {
  const s = start?.trim();
  let seed: number;
  if (!s) {
    seed = Math.floor(Math.random() * 0x7fffffff) + 1;
  } else if (s.startsWith("{")) {
    try {
      seed = JSON.parse(s).seed;
    } catch {
      seed = NaN;
    }
  } else {
    seed = Number(/^(?:seed=)?(\d+)$/i.exec(s)?.[1]);
  }
  if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) {
    throw new Error("Bad Liar's Dice start position: send a seed from 1 to 4294967295, like \"42\" or \"seed=42\"");
  }
  return deal(seed, 1, { p1: START_DICE, p2: START_DICE }, "p1", null, []);
}

/** Every legal raise from the lowest up, then "liar" once there's a bid to call. */
export function liarsDiceLegalMoves(state: LiarsDiceState): string[] {
  if (state.finished) return [];
  const bid = state.bids.at(-1);
  const moves: string[] = [];
  for (let count = bid?.count ?? 1; count <= diceInPlay(state); count++) {
    for (let face = bid && count === bid.count ? bid.face + 1 : 1; face <= FACES; face++) moves.push(`${count}x${face}`);
  }
  if (bid) moves.push("liar");
  return moves;
}

export function parseLiarsDiceMove(state: LiarsDiceState, input: unknown): { move: LiarsDiceMove; san: string } | { error: string } {
  const legal = liarsDiceLegalMoves(state);
  if (!legal.length) return { error: "The match is already over" };
  const raw = typeof input === "string" ? input.trim().toLowerCase() : "";
  const bid = /^(?:bid\s+)?(\d{1,2})(?:\s*[x×*]\s*|\s+)([1-6])(?:'?s)?$/.exec(raw);
  const san = bid ? `${Number(bid[1])}x${bid[2]}` : raw === "challenge" || raw === "call liar" ? "liar" : raw;
  if (legal.includes(san)) return { move: { notation: san }, san };
  const last = state.bids.at(-1);
  const why = last
    ? `The bid is ${last.count}x${last.face}: raise it (more dice of any face, or ${last.count} of a higher face, up to ${diceInPlay(state)} dice) or call "liar".`
    : `Open the round with a bid like "2x4" (at least two fours among all ${diceInPlay(state)} dice).`;
  return { error: `Illegal or unreadable move ${JSON.stringify(input)}. ${why} Legal moves: ${legal.join(", ")}` };
}

export function applyLiarsDiceMove(state: LiarsDiceState, notation: string): LiarsDiceState {
  const parsed = parseLiarsDiceMove(state, notation);
  if ("error" in parsed) throw new Error(parsed.error);
  const actor = state.currentPlayer;
  const moveHistory = [...state.moveHistory, parsed.san];

  if (parsed.san !== "liar") {
    const [count, face] = parsed.san.split("x").map(Number);
    return { ...state, currentPlayer: otherSeat(actor), bids: [...state.bids, { by: actor, count, face }], moveHistory };
  }

  const bid = state.bids.at(-1)!;
  const actual = countMatches([...state.dice.p1, ...state.dice.p2], bid.face);
  const loser = actual >= bid.count ? actor : bid.by;
  const lastRound: RoundSummary = { round: state.round, bid, challenger: actor, actual, loser, dice: state.dice };
  const counts = { p1: state.dice.p1.length, p2: state.dice.p2.length };
  counts[loser]--;
  if (counts[loser] === 0) {
    return { ...state, dice: { ...state.dice, [loser]: [] }, bids: [], lastRound, finished: true, moveHistory };
  }
  return deal(state.seed, state.round + 1, counts, loser, lastRound, moveHistory);
}

// ---------------------------------------------------------------- per-seat & spectator views

/**
 * The position as JSON. With `seat`, the seed is left out and the other seat's dice read `"?"`; without it
 * (spectator, replay, saved or finished match) everything shows.
 */
export function liarsDicePosition(state: LiarsDiceState, seat?: string): string {
  const show = (s: LiarsDiceSeat) => (isSeat(seat) && seat !== s ? state.dice[s].map(() => "?") : state.dice[s]);
  return JSON.stringify({
    ...(isSeat(seat) ? {} : { seed: state.seed }),
    round: state.round,
    toMove: state.currentPlayer,
    dice: { p1: show("p1"), p2: show("p2") },
    bid: state.bids.at(-1) ?? null,
    ...(state.lastRound ? { lastRound: state.lastRound } : {}),
    ...(state.finished ? { finished: true } : {}),
  });
}

export function liarsDiceBoardText(state: LiarsDiceState, seat?: string): string {
  const bid = state.bids.at(-1);
  const row = (s: LiarsDiceSeat) => {
    const dice = state.dice[s].map((d) => (isSeat(seat) && seat !== s ? "?" : d)).join(" ");
    return `${s}: [${dice}]  ${state.dice[s].length} left${state.currentPlayer === s && !state.finished ? "  <-- to act" : ""}`;
  };
  const lines = [
    `Round ${state.round} · ${diceInPlay(state)} dice in play · ones are wild`,
    row("p1"),
    row("p2"),
    `Bids: ${state.bids.length ? state.bids.map((b) => `${b.by} ${b.count}x${b.face}`).join(", ") : "(none yet)"}`,
  ];
  if (bid) lines.push(`To beat: ${bid.count}x${bid.face} (at least ${bid.count} dice showing ${bid.face}${bid.face === 1 ? "" : " or 1"})`);
  const r = state.lastRound;
  if (r) {
    lines.push(`Last round: ${r.challenger} called ${r.bid.by}'s ${r.bid.count}x${r.bid.face}; there were ${r.actual} (p1 [${r.dice.p1.join(" ")}], p2 [${r.dice.p2.join(" ")}]), so ${r.loser} lost a die`);
  }
  return lines.join("\n");
}

export function liarsDiceExtraView(state: LiarsDiceState, seat?: string): Record<string, unknown> {
  return {
    round: state.round,
    ...(isSeat(seat) ? { yourDice: state.dice[seat] } : { dice: state.dice }),
    diceCount: { p1: state.dice.p1.length, p2: state.dice.p2.length },
    currentBid: state.bids.at(-1) ?? null,
    bids: state.bids,
    lastRound: state.lastRound,
  };
}

export const liarsDiceProtocol: ProtocolDefinition<LiarsDiceState, LiarsDiceMove> = {
  id: "liarsdice",
  name: "Liar's Dice",
  initializeState: () => createLiarsDiceState(),

  validateMove(state, move, playerId) {
    if (state.finished) return { legal: false, messages: ["The match is already over"], violations: ["GAME_OVER"] };
    if (playerId !== state.currentPlayer) return { legal: false, messages: [`It is ${state.currentPlayer}'s turn`], violations: ["WRONG_PLAYER"] };
    const parsed = parseLiarsDiceMove(state, move?.notation ?? move);
    return "error" in parsed ? { legal: false, messages: [parsed.error], violations: ["ILLEGAL_MOVE"] } : { legal: true, messages: [], violations: [] };
  },

  applyMove: (state, move) => applyLiarsDiceMove(state, move.notation),

  checkCompletion(state, turns) {
    if (!state.finished) return { complete: false };
    const winner: LiarsDiceSeat = state.dice.p1.length ? "p1" : "p2";
    const loser = otherSeat(winner);
    const result: MatchResult = {
      outcome: "win",
      winnerId: winner,
      loserId: loser,
      reason: `last dice standing, ${state.dice[winner].length} left`,
      scores: { [winner]: 1, [loser]: 0 },
      statistics: { totalTurns: turns.length, durationMs: 0, players: {} },
    };
    return { complete: true, result };
  },

  getNextPlayer: (state) => state.currentPlayer,
  serializeStateForBot: (state) => state,
};

// ---------------------------------------------------------------- house bots (strictly per-seat, zero peeking)

/** All a house bot gets: no seed, and only the number of dice the other seat holds. */
export interface LiarsDiceBotView {
  seat: LiarsDiceSeat;
  yourDice: number[];
  opponentDice: number;
  bids: Bid[];
  legalMoves: string[];
}

export function buildLiarsDiceBotView(state: LiarsDiceState, seat: LiarsDiceSeat): LiarsDiceBotView {
  return {
    seat,
    yourDice: [...state.dice[seat]],
    opponentDice: state.dice[otherSeat(seat)].length,
    bids: state.bids,
    legalMoves: liarsDiceLegalMoves(state),
  };
}

/** Chance that at least `need` of `n` unseen dice count towards `face`. */
export function chanceAtLeast(need: number, n: number, face: number): number {
  const p = face === 1 ? 1 / 6 : 1 / 3;
  let term = (1 - p) ** n; // exactly k matches, from k = 0
  let below = 0;
  for (let k = 0; k < need; k++) {
    below += term;
    term *= ((n - k) / (k + 1)) * (p / (1 - p));
  }
  return Math.max(0, 1 - below);
}

/** How likely a bid is to hold for someone holding `dice`, with `unseen` dice on the other side. */
const chanceOf = (bid: { count: number; face: number }, dice: readonly number[], unseen: number) =>
  chanceAtLeast(bid.count - countMatches(dice, bid.face), unseen, bid.face);

const raisesOf = (view: LiarsDiceBotView) =>
  view.legalMoves.filter((m) => m !== "liar").map((notation) => {
    const [count, face] = notation.split("x").map(Number);
    return { notation, count, face };
  });

export type LiarsDiceBot = (state: LiarsDiceState) => LiarsDiceMove;

const wrapBot = (decide: (view: LiarsDiceBotView) => string): LiarsDiceBot => (state) => ({
  notation: decide(buildLiarsDiceBotView(state, state.currentPlayer)),
});

export const liarsDiceRandom = (rng: Rng): LiarsDiceBot => wrapBot((view) => view.legalMoves[Math.floor(rng() * view.legalMoves.length)]);

/** Odds Caller: plays the odds of its own dice only. Calls an unlikely bid, else raises to one that probably holds. */
export const liarsDiceOdds = (rng: Rng): LiarsDiceBot => wrapBot((view) => {
  const bid = view.bids.at(-1);
  const holds = bid ? chanceOf(bid, view.yourDice, view.opponentDice) : 1;
  if (holds < 0.35) return "liar";
  const raises = raisesOf(view).map((r) => ({ ...r, chance: chanceOf(r, view.yourDice, view.opponentDice) }));
  const safe = raises.filter((r) => r.chance >= 0.6);
  if (safe.length) return safe[Math.floor(rng() * safe.length)].notation;
  const best = raises.reduce<(typeof raises)[number] | null>((a, r) => (a && a.chance >= r.chance ? a : r), null);
  return best && best.chance > 1 - holds ? best.notation : "liar";
});

/** Every hand of `n` dice as a sorted roll, with how many ordered rolls make it (252 hands at five dice). */
function allHands(n: number, from = 1): { dice: number[]; ways: number }[] {
  if (n === 0) return [{ dice: [], ways: 1 }];
  const hands: { dice: number[]; ways: number }[] = [];
  for (let face = from; face <= FACES; face++) {
    // `take` dice of this face, the rest strictly higher: C(n, take) ways to place them.
    for (let take = 1, choose = n; take <= n; choose = (choose * (n - take)) / (take + 1), take++) {
      for (const rest of allHands(n - take, face + 1)) hands.push({ dice: [...Array<number>(take).fill(face), ...rest.dice], ways: choose * rest.ways });
    }
  }
  return hands;
}

/**
 * Bluff Reader: weighs every hand the other seat could hold by how well it explains that seat's bids this
 * round, then picks the move most likely to win the round. A raise wins when it gets called and holds; one
 * that would go uncalled counts as even, which is why it bluffs when a call looks unlikely.
 */
export const liarsDiceReader = (rng: Rng): LiarsDiceBot => wrapBot((view) => {
  const mine = view.yourDice.length;
  const theirBids = view.bids.filter((b) => b.by !== view.seat);
  const hands = allHands(view.opponentDice).map(({ dice, ways }) => ({
    dice,
    weight: theirBids.reduce((w, b) => w * (0.15 + chanceOf(b, dice, mine)), ways),
  }));
  const total = hands.reduce((sum, h) => sum + h.weight, 0);
  const holds = (b: { count: number; face: number }, dice: number[]) => countMatches(view.yourDice, b.face) + countMatches(dice, b.face) >= b.count;

  let best = { notation: "liar", value: -1 };
  const bid = view.bids.at(-1);
  if (bid) best.value = hands.reduce((sum, h) => sum + (holds(bid, h.dice) ? 0 : h.weight), 0) / total;
  for (const raise of raisesOf(view)) {
    let value = 0;
    for (const h of hands) {
      const called = 1 / (1 + Math.exp(12 * (chanceOf(raise, h.dice, mine) - 0.4)));
      value += h.weight * (called * (holds(raise, h.dice) ? 1 : 0) + (1 - called) * 0.5);
    }
    value = value / total + rng() * 0.03; // a little noise, so the same dice don't always give the same bid
    if (value > best.value) best = { notation: raise.notation, value };
  }
  return best.notation;
});

export const LIARSDICE_HOUSE_BOTS = {
  "random-mover": { name: "Random Mover", create: liarsDiceRandom },
  "search-engine": { name: "Odds Caller", create: liarsDiceOdds },
  "strong-engine": { name: "Bluff Reader", create: liarsDiceReader },
} as const;

/** A house-bot match for the demo, played the same way every time for a given seed. */
export function playLiarsDiceDemo(id: string, seed: number, p1: keyof typeof LIARSDICE_HOUSE_BOTS, p2: keyof typeof LIARSDICE_HOUSE_BOTS) {
  const rng = seededRng(seed);
  const bots = { p1: LIARSDICE_HOUSE_BOTS[p1].create(rng), p2: LIARSDICE_HOUSE_BOTS[p2].create(rng) };
  let state = createLiarsDiceState(`seed=${seed}`);
  const startPosition = liarsDicePosition(state);
  while (!state.finished) state = applyLiarsDiceMove(state, bots[state.currentPlayer](state).notation);
  const { result } = liarsDiceProtocol.checkCompletion(state, []);
  return {
    id,
    game: "liarsdice" as const,
    seed,
    players: { p1: { name: LIARSDICE_HOUSE_BOTS[p1].name }, p2: { name: LIARSDICE_HOUSE_BOTS[p2].name } },
    startPosition,
    moves: state.moveHistory.map((san) => ({ san })),
    result: { winner: result!.winnerId as LiarsDiceSeat, reason: result!.reason },
  };
}
