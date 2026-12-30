import type { MatchResult, ProtocolDefinition } from "../match-runner";
import { seededRng, type Rng } from "../house-bots";

/**
 * No-Limit Texas Hold'em for Bot Arena, for two to six seats: `"p1"` to `"p6"`.
 *
 * A match is a fixed number of hands (default 10) starting at 1,000 chips each with 5/10 blinds.
 * Every hand's 52-card deck is shuffled from the match seed and hand number, so a match replays
 * identically from its startPosition. The two seats after the button post the blinds and the seat after
 * them acts first; heads-up the button posts the Small Blind and acts first preflop, last after that.
 * Actions are `fold`, `check`, `call`, `bet <amount>`, and `raise <total>` (plus `all-in` alias). A seat
 * with no chips left is out. Each seat's turn view hides the match seed and the other seats' hole cards
 * until the match finishes.
 */

export const HOLDEM_SEATS = ["p1", "p2", "p3", "p4", "p5", "p6"] as const;
export type HoldemSeat = (typeof HOLDEM_SEATS)[number];
type PerSeat<T> = Partial<Record<HoldemSeat, T>>;
export type Street = "preflop" | "flop" | "turn" | "river" | "showdown";

export const START_STACK = 1000;
export const SMALL_BLIND = 5;
export const BIG_BLIND = 10;
export const DEFAULT_HANDS = 10;

const RANKS = "23456789TJQKA";
const SUITS = "shdc";
const DECK: readonly string[] = [...RANKS].flatMap((r) => [...SUITS].map((s) => `${r}${s}`));

export interface HandEval {
  /** Comparable integer score: higher is always better. */
  score: number;
  /** 0 High Card .. 8 Straight Flush. */
  category: number;
  name: string;
}

const CATEGORY_NAMES = [
  "High Card",
  "One Pair",
  "Two Pair",
  "Three of a Kind",
  "Straight",
  "Flush",
  "Full House",
  "Four of a Kind",
  "Straight Flush",
] as const;

const cardRank = (c: string) => RANKS.indexOf(c[0]) + 2; // 2..14
const cardSuit = (c: string) => SUITS.indexOf(c[1]);

function pack(cat: number, r0: number, r1 = 0, r2 = 0, r3 = 0, r4 = 0): number {
  return (cat << 20) | (r0 << 16) | (r1 << 12) | (r2 << 8) | (r3 << 4) | r4;
}

/** Exact evaluator for a 5-card poker hand. */
function eval5(r: number[], s: number[]): { score: number; category: number } {
  const flush = s[0] === s[1] && s[1] === s[2] && s[2] === s[3] && s[3] === s[4];
  // Sort ranks descending (small 5-element insertion sort is faster than Array.sort).
  const a = [r[0], r[1], r[2], r[3], r[4]];
  for (let i = 1; i < 5; i++) {
    const v = a[i];
    let j = i - 1;
    while (j >= 0 && a[j] < v) { a[j + 1] = a[j]; j--; }
    a[j + 1] = v;
  }

  // Count rank multiplicities.
  const groups: [number, number][] = []; // [count, rank]
  for (let i = 0; i < 5; ) {
    let j = i + 1;
    while (j < 5 && a[j] === a[i]) j++;
    groups.push([j - i, a[i]]);
    i = j;
  }
  groups.sort((x, y) => y[0] - x[0] || y[1] - x[1]);

  // Straight check (only possible when all 5 ranks are distinct).
  let straightHigh = 0;
  if (groups.length === 5) {
    if (a[0] - a[4] === 4) straightHigh = a[0];
    else if (a[0] === 14 && a[1] === 5 && a[2] === 4 && a[3] === 3 && a[4] === 2) straightHigh = 5; // wheel A-2-3-4-5
  }

  if (flush && straightHigh) return { score: pack(8, straightHigh), category: 8 };
  if (groups[0][0] === 4) return { score: pack(7, groups[0][1], groups[1][1]), category: 7 };
  if (groups[0][0] === 3 && groups[1][0] === 2) return { score: pack(6, groups[0][1], groups[1][1]), category: 6 };
  if (flush) return { score: pack(5, a[0], a[1], a[2], a[3], a[4]), category: 5 };
  if (straightHigh) return { score: pack(4, straightHigh), category: 4 };
  if (groups[0][0] === 3) return { score: pack(3, groups[0][1], groups[1][1], groups[2][1]), category: 3 };
  if (groups[0][0] === 2 && groups[1][0] === 2) return { score: pack(2, groups[0][1], groups[1][1], groups[2][1]), category: 2 };
  if (groups[0][0] === 2) return { score: pack(1, groups[0][1], groups[1][1], groups[2][1], groups[3][1]), category: 1 };
  return { score: pack(0, a[0], a[1], a[2], a[3], a[4]), category: 0 };
}

/** Exact best 5-card hand from 5 to 7 cards. */
export function evaluateHand(cards: readonly string[]): HandEval {
  const n = cards.length;
  const ranks = cards.map(cardRank);
  const suits = cards.map(cardSuit);
  let bestScore = -1;
  let bestCat = 0;
  const r5 = [0, 0, 0, 0, 0];
  const s5 = [0, 0, 0, 0, 0];

  for (let i = 0; i < n - 4; i++) {
    r5[0] = ranks[i]; s5[0] = suits[i];
    for (let j = i + 1; j < n - 3; j++) {
      r5[1] = ranks[j]; s5[1] = suits[j];
      for (let k = j + 1; k < n - 2; k++) {
        r5[2] = ranks[k]; s5[2] = suits[k];
        for (let l = k + 1; l < n - 1; l++) {
          r5[3] = ranks[l]; s5[3] = suits[l];
          for (let m = l + 1; m < n; m++) {
            r5[4] = ranks[m]; s5[4] = suits[m];
            const ev = eval5(r5, s5);
            if (ev.score > bestScore) {
              bestScore = ev.score;
              bestCat = ev.category;
            }
          }
        }
      }
    }
  }
  const name = bestCat === 8 && ((bestScore >> 16) & 15) === 14 ? "Royal Flush" : CATEGORY_NAMES[bestCat];
  return { score: bestScore, category: bestCat, name };
}

export interface HandSummary {
  hand: number;
  /** The seat that took every chip in the pot, or null when it was split or side pots went to different seats. */
  winner: HoldemSeat | null;
  pot: number;
  reason: string;
  /** Chips each seat took, in matches of three or more seats. */
  won?: PerSeat<number>;
  /** The full board and the hands shown (nobody who folded); null when everyone else folded. */
  showdown: ({ board: string[] } & PerSeat<{ cards: [string, string]; rank: string }>) | null;
}

export interface HoldemState {
  seed: number;
  maxHands: number;
  handNumber: number;
  /** Every seat of the match in table order, busted ones included. */
  seats: HoldemSeat[];
  /** Seats still holding cards in this hand. */
  live: HoldemSeat[];
  button: HoldemSeat;
  currentPlayer: HoldemSeat;
  street: Street;
  stacks: Record<HoldemSeat, number>;
  pot: number;
  streetBet: Record<HoldemSeat, number>;
  /** Chips put in over the whole hand: what side pots are built from. */
  committed: Record<HoldemSeat, number>;
  currentBet: number;
  lastRaiseSize: number;
  actedThisStreet: Record<HoldemSeat, boolean>;
  /** Visible community cards on the current street (0, 3, 4 or 5). */
  board: string[];
  /** All 5 pre-shuffled community cards for this hand (hidden until their street is dealt). */
  deckBoard: [string, string, string, string, string];
  /** Hole cards of every seat dealt into this hand. */
  hole: Record<HoldemSeat, [string, string]>;
  lastHand: HandSummary | null;
  finished: boolean;
  moveHistory: string[];
}

export interface HoldemMove {
  notation: string;
}

const perSeat = <T>(seats: readonly HoldemSeat[], value: (s: HoldemSeat) => T) =>
  Object.fromEntries(seats.map((s) => [s, value(s)])) as Record<HoldemSeat, T>;

/** The seats in turn order, starting after `from` and ending on it. */
function after(seats: readonly HoldemSeat[], from: HoldemSeat): HoldemSeat[] {
  const i = seats.indexOf(from) + 1;
  return [...seats.slice(i), ...seats.slice(0, i)];
}

function shuffleDeck(seed: number, handNumber: number): string[] {
  const handSeed = ((seed ^ Math.imul(handNumber, 0x9e3779b1)) >>> 0) || 1;
  const rng = seededRng(handSeed);
  const deck = [...DECK];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

/** Out of the match: no chips left and no hand in play. */
export const holdemOut = (state: HoldemState, seat: string) => state.stacks[seat as HoldemSeat] === 0 && !state.live.includes(seat as HoldemSeat);

function needsToAct(s: HoldemState, seat: HoldemSeat): boolean {
  if (!s.live.includes(seat)) return false;
  const facing = s.streetBet[seat] < s.currentBet;
  if (s.stacks[seat] === 0) {
    // Two-seat matches let a player raise someone already all-in, who then answers with no chips to add.
    // Kept so every saved heads-up match still replays; tables of three or more don't offer that raise.
    return s.seats.length === 2 && facing && !s.actedThisStreet[seat];
  }
  // With nobody left who could call, there is nothing to bet at.
  return facing || (!s.actedThisStreet[seat] && s.live.some((o) => o !== seat && s.stacks[o] > 0));
}

/** Moves on after an action: the next seat that owes one, the next street, or the end of the hand. */
function proceed(s: HoldemState, order: HoldemSeat[]): HoldemState {
  if (s.live.length === 1) {
    const [winner] = s.live;
    const lastHand: HandSummary = {
      hand: s.handNumber, winner, pot: s.pot, reason: "fold",
      ...(s.seats.length > 2 ? { won: { [winner]: s.pot } } : {}),
      showdown: null,
    };
    return endHand({ ...s, stacks: { ...s.stacks, [winner]: s.stacks[winner] + s.pot } }, lastHand);
  }
  const next = order.find((seat) => needsToAct(s, seat));
  if (next) return { ...s, currentPlayer: next };
  if (s.street === "river" || s.live.filter((seat) => s.stacks[seat] > 0).length < 2) return showdown(s);
  const street: Street = s.street === "preflop" ? "flop" : s.street === "flop" ? "turn" : "river";
  return proceed(
    {
      ...s,
      street,
      board: s.deckBoard.slice(0, street === "flop" ? 3 : street === "turn" ? 4 : 5),
      streetBet: perSeat(s.seats, () => 0),
      currentBet: 0,
      lastRaiseSize: BIG_BLIND,
      actedThisStreet: perSeat(s.seats, () => false),
    },
    after(s.seats, s.button), // Postflop the first live seat after the button acts first.
  );
}

/** Compares the live hands for the main pot and every side pot, and pays them. */
function showdown(s: HoldemState): HoldemState {
  const stacks = { ...s.stacks };
  const committed = { ...s.committed };
  let pot = s.pot;
  // Give back what nobody could call: the part of the biggest bet above the next biggest.
  const [most, second] = [...s.seats].sort((a, b) => committed[b] - committed[a]);
  if (s.live.includes(most) && committed[most] > committed[second]) {
    const excess = committed[most] - committed[second];
    stacks[most] += excess;
    committed[most] -= excess;
    pot -= excess;
  }

  const evals = perSeat(s.live, (seat) => evaluateHand([...s.hole[seat], ...s.deckBoard]));
  const won = perSeat(s.seats, () => 0);
  const levels = [...new Set(s.live.map((seat) => committed[seat]))].sort((a, b) => a - b);
  let floor = 0;
  let winners: HoldemSeat[] = [];
  for (const [i, level] of levels.entries()) {
    const ceiling = i === levels.length - 1 ? Infinity : level; // chips a seat that left had in above the top go with the last pot
    const chips = s.seats.reduce((sum, seat) => sum + Math.max(0, Math.min(committed[seat], ceiling) - floor), 0);
    const eligible = after(s.seats, s.button).filter((seat) => s.live.includes(seat) && committed[seat] >= level);
    const best = Math.max(...eligible.map((seat) => evals[seat].score));
    winners = eligible.filter((seat) => evals[seat].score === best);
    const share = Math.floor(chips / winners.length);
    // Odd chips go one each to the first winners after the button.
    winners.forEach((seat, n) => (won[seat] += share + (n < chips % winners.length ? 1 : 0)));
    floor = level;
  }
  for (const seat of s.seats) stacks[seat] += won[seat];

  const paid = s.seats.filter((seat) => won[seat] > 0);
  const lastHand: HandSummary = {
    hand: s.handNumber,
    winner: paid.length === 1 ? paid[0] : null,
    pot,
    reason: paid.length === 1
      ? evals[paid[0]].name
      : levels.length === 1
        ? `split pot (${evals[winners[0]].name})`
        : `side pots: ${paid.map((seat) => `${seat} won ${won[seat]} (${evals[seat].name})`).join(", ")}`,
    ...(s.seats.length > 2 ? { won: Object.fromEntries(paid.map((seat) => [seat, won[seat]])) } : {}),
    showdown: { board: [...s.deckBoard], ...perSeat(s.live, (seat) => ({ cards: [...s.hole[seat]] as [string, string], rank: evals[seat].name })) },
  };
  return endHand({ ...s, stacks, street: "showdown", board: [...s.deckBoard], currentPlayer: s.button }, lastHand);
}

/** The pot is paid: deal the next hand, or finish when the hands or the opponents have run out. */
function endHand(s: HoldemState, lastHand: HandSummary): HoldemState {
  const alive = s.seats.filter((seat) => s.stacks[seat] > 0);
  if (alive.length < 2 || s.handNumber >= s.maxHands) {
    return {
      ...s,
      pot: 0,
      streetBet: perSeat(s.seats, () => 0),
      currentBet: 0,
      lastRaiseSize: BIG_BLIND,
      actedThisStreet: perSeat(s.seats, () => true),
      lastHand,
      finished: true,
    };
  }
  return dealHand(s, s.handNumber + 1, after(s.seats, s.button).find((seat) => s.stacks[seat] > 0)!, s.stacks, lastHand);
}

function dealHand(
  match: Pick<HoldemState, "seed" | "maxHands" | "seats" | "moveHistory">,
  handNumber: number,
  button: HoldemSeat,
  startStacks: Record<HoldemSeat, number>,
  lastHand: HandSummary | null,
): HoldemState {
  const { seats } = match;
  const deck = shuffleDeck(match.seed, handNumber);
  const order = after(seats, button).filter((seat) => startStacks[seat] > 0);
  const n = order.length;
  // Heads-up the button posts the small blind; otherwise the next two seats post.
  if (n === 2) order.reverse();
  const [sbSeat, bbSeat] = order;
  const hole = Object.fromEntries(order.map((seat, i) => [seat, [deck[i], deck[i + n]]])) as HoldemState["hole"];
  const deckBoard = deck.slice(2 * n, 2 * n + 5) as HoldemState["deckBoard"];

  const stacks = { ...startStacks };
  const streetBet = perSeat(seats, () => 0);
  for (const [seat, blind] of [[sbSeat, SMALL_BLIND], [bbSeat, BIG_BLIND]] as const) {
    streetBet[seat] = Math.min(blind, stacks[seat]);
    stacks[seat] -= streetBet[seat];
  }

  const state: HoldemState = {
    ...match,
    handNumber,
    live: seats.filter((seat) => order.includes(seat)),
    button,
    currentPlayer: sbSeat,
    street: "preflop",
    stacks,
    pot: streetBet[sbSeat] + streetBet[bbSeat],
    streetBet,
    committed: { ...streetBet },
    currentBet: n === 2 ? Math.max(streetBet[sbSeat], streetBet[bbSeat]) : BIG_BLIND,
    lastRaiseSize: BIG_BLIND,
    actedThisStreet: perSeat(seats, () => false),
    board: [],
    deckBoard,
    hole,
    lastHand,
    finished: false,
  };
  // Heads-up with a blind all-in and nothing left to call: straight to the showdown.
  if (n === 2 && (stacks[sbSeat] === 0 || (stacks[bbSeat] === 0 && streetBet[sbSeat] >= streetBet[bbSeat]))) return showdown(state);
  return proceed(state, after(seats, bbSeat)); // Preflop the seat after the big blind acts first; heads-up that's the button.
}

function parseStartSpec(start?: string): { seed: number; maxHands: number; players?: number } {
  if (start === undefined || start.trim() === "") {
    return { seed: (Math.floor(Math.random() * 0x7fffffff) + 1) >>> 0, maxHands: DEFAULT_HANDS };
  }
  const s = start.trim();
  // JSON position string (saved match / replay / resume). Two-seat matches carry no `players`.
  if (s.startsWith("{")) {
    let parsed: { seed?: unknown; hands?: unknown; players?: unknown };
    try {
      parsed = JSON.parse(s);
    } catch {
      throw new Error("Bad Hold'em start position: expected a seed integer, 'seed=<n>' or a saved startPosition JSON");
    }
    if (typeof parsed.seed !== "number" || !Number.isInteger(parsed.seed) || parsed.seed <= 0) {
      throw new Error("Bad Hold'em start position: missing positive integer seed");
    }
    const hands = parsed.hands === undefined ? DEFAULT_HANDS : Number(parsed.hands);
    if (!Number.isInteger(hands) || hands < 1 || hands > 100) {
      throw new Error("Bad Hold'em start position: hands must be an integer from 1 to 100");
    }
    return { seed: parsed.seed, maxHands: hands, players: parsed.players === undefined ? 2 : Number(parsed.players) };
  }
  // Plain integer seed or "seed=42" / "seed=42;hands=6".
  if (/^\d+$/.test(s)) {
    const seed = Number(s);
    if (seed <= 0 || seed > 0xffffffff) throw new Error("Bad Hold'em seed: must be 1..4294967295");
    return { seed, maxHands: DEFAULT_HANDS };
  }
  const kv = /^seed=(\d+)(?:;hands=(\d+))?$/i.exec(s);
  if (kv) {
    const seed = Number(kv[1]);
    const maxHands = kv[2] ? Number(kv[2]) : DEFAULT_HANDS;
    if (seed <= 0 || seed > 0xffffffff || maxHands < 1 || maxHands > 100) {
      throw new Error("Bad Hold'em start spec: seed must be 1..4294967295 and hands 1..100");
    }
    return { seed, maxHands };
  }
  throw new Error("Bad Hold'em start position: send a positive seed like '42' or 'seed=42;hands=10'");
}

/** A new match. `players` is the number of seats taken; a saved startPosition carries its own. */
export function createHoldemState(start?: string, players?: number): HoldemState {
  const spec = parseStartSpec(start);
  const n = spec.players ?? players ?? 2;
  if (!Number.isInteger(n) || n < 2 || n > HOLDEM_SEATS.length) throw new Error(`Bad Hold'em start position: players must be 2 to ${HOLDEM_SEATS.length}`);
  if (players !== undefined && players !== n) throw new Error(`Bad Hold'em start position: it's for ${n} players, not ${players}`);
  const seats = HOLDEM_SEATS.slice(0, n);
  return dealHand({ seed: spec.seed, maxHands: spec.maxHands, seats, moveHistory: [] }, 1, "p1", perSeat(seats, () => START_STACK), null);
}

export interface BettingBounds {
  toCall: number;
  pot: number;
  stack: number;
  currentBet: number;
  minBet: number | null;
  maxBet: number | null;
  minRaiseTo: number | null;
  maxRaiseTo: number | null;
}

export function bettingBounds(state: HoldemState): BettingBounds {
  const actor = state.currentPlayer;
  const stack = state.stacks[actor];
  const myBet = state.streetBet[actor];

  if (state.finished) {
    return { toCall: 0, pot: state.pot, stack, currentBet: 0, minBet: null, maxBet: null, minRaiseTo: null, maxRaiseTo: null };
  }
  const toCall = Math.max(0, state.currentBet - myBet);
  if (state.currentBet === 0) {
    const minBet = stack > 0 ? Math.min(BIG_BLIND, stack) : null;
    const maxBet = stack > 0 ? stack : null;
    return { toCall: 0, pot: state.pot, stack, currentBet: 0, minBet, maxBet, minRaiseTo: null, maxRaiseTo: null };
  }
  // Raising needs someone with chips to answer it (see needsToAct for the two-seat exception).
  // ponytail: an all-in raise below the minimum reopens the betting; strict rules wouldn't let seats that already acted re-raise.
  const canRaise = stack > toCall && (state.seats.length === 2 || state.live.some((s) => s !== actor && state.stacks[s] > 0));
  const maxRaiseTo = canRaise ? myBet + stack : null;
  const minRaiseTo = canRaise ? Math.min(myBet + stack, state.currentBet + Math.max(state.lastRaiseSize, BIG_BLIND)) : null;
  return { toCall, pot: state.pot, stack, currentBet: state.currentBet, minBet: null, maxBet: null, minRaiseTo, maxRaiseTo };
}

/** Curated legal moves (all discrete actions plus standard bet/raise sizings); parseHoldemMove accepts any legal integer in range. */
export function holdemLegalMoves(state: HoldemState): string[] {
  if (state.finished) return [];
  const b = bettingBounds(state);
  const moves: string[] = [];

  if (b.toCall === 0) moves.push("check");
  else moves.push("fold", "call");
  if (b.minBet !== null && b.maxBet !== null) {
    const sizes = new Set<number>([
      b.minBet,
      Math.min(b.maxBet, Math.max(b.minBet, Math.round(b.pot / 2))),
      Math.min(b.maxBet, Math.max(b.minBet, b.pot)),
      b.maxBet,
    ]);
    for (const amt of [...sizes].sort((a, c) => a - c)) moves.push(`bet ${amt}`);
  }
  // Not only when facing a bet: the big blind may raise a limp, with nothing to call.
  if (b.minRaiseTo !== null && b.maxRaiseTo !== null) {
    const potRaise = state.currentBet + b.pot + b.toCall;
    const halfPotRaise = state.currentBet + Math.round((b.pot + b.toCall) / 2);
    const sizes = new Set<number>([
      b.minRaiseTo,
      Math.min(b.maxRaiseTo, Math.max(b.minRaiseTo, halfPotRaise)),
      Math.min(b.maxRaiseTo, Math.max(b.minRaiseTo, potRaise)),
      b.maxRaiseTo,
    ]);
    for (const amt of [...sizes].sort((a, c) => a - c)) moves.push(`raise ${amt}`);
  }
  return moves;
}

export function parseHoldemMove(state: HoldemState, input: unknown): { move: HoldemMove; san: string } | { error: string } {
  if (state.finished) return { error: "The match is already over" };
  const b = bettingBounds(state);
  const legal = holdemLegalMoves(state);
  if (typeof input !== "string") {
    return { error: `Illegal or unreadable action ${JSON.stringify(input)}. Sample legal actions: ${legal.join(", ")}` };
  }
  const raw = input.trim().toLowerCase().replace(/\s+/g, " ");

  if (raw === "all-in" || raw === "allin") {
    if (b.maxBet !== null) return { move: { notation: `bet ${b.maxBet}` }, san: `bet ${b.maxBet}` };
    if (b.maxRaiseTo !== null) return { move: { notation: `raise ${b.maxRaiseTo}` }, san: `raise ${b.maxRaiseTo}` };
    if (b.toCall > 0) return { move: { notation: "call" }, san: "call" };
    return { error: `Cannot go all-in here. Legal actions: ${legal.join(", ")}` };
  }
  if (raw === "check") {
    if (b.toCall === 0) return { move: { notation: "check" }, san: "check" };
    return { error: `Cannot check facing a bet of ${b.toCall}. Legal actions: ${legal.join(", ")}` };
  }
  if (raw === "fold") {
    if (b.toCall > 0) return { move: { notation: "fold" }, san: "fold" };
    return { error: `No bet to fold to — send "check" or a bet. Legal actions: ${legal.join(", ")}` };
  }
  if (raw === "call") {
    if (b.toCall > 0) return { move: { notation: "call" }, san: "call" };
    return { error: `Nothing to call — send "check" or a bet. Legal actions: ${legal.join(", ")}` };
  }

  const betMatch = /^bet\s+(\d+)$/.exec(raw);
  if (betMatch) {
    const amt = Number(betMatch[1]);
    if (b.minBet === null || b.maxBet === null) {
      return { error: `Cannot bet here (facing ${b.currentBet}; use "raise <total>" instead). Legal actions: ${legal.join(", ")}` };
    }
    if (amt < b.minBet || amt > b.maxBet) {
      return { error: `Bet ${amt} out of range: send an integer from ${b.minBet} to ${b.maxBet}.` };
    }
    return { move: { notation: `bet ${amt}` }, san: `bet ${amt}` };
  }

  const raiseMatch = /^raise(?:\s+to)?\s+(\d+)$/.exec(raw);
  if (raiseMatch) {
    const amt = Number(raiseMatch[1]);
    if (b.minRaiseTo === null || b.maxRaiseTo === null) {
      return { error: `Cannot raise here. Legal actions: ${legal.join(", ")}` };
    }
    if (amt < b.minRaiseTo || amt > b.maxRaiseTo) {
      return { error: `Raise to ${amt} out of range: send an integer from ${b.minRaiseTo} to ${b.maxRaiseTo}.` };
    }
    return { move: { notation: `raise ${amt}` }, san: `raise ${amt}` };
  }

  return { error: `Illegal or unreadable action ${JSON.stringify(input)}. Legal actions include: ${legal.join(", ")}` };
}

/** How the move list records a seat that left the table (see `leaveHoldem`). Never a move a player can send. */
const LEFT = /^(p[1-6]) out$/;

/**
 * Takes a seat out of a match of three or more: it resigned or forfeited. Its hand is folded, what it already
 * bet stays in the pot, and its other chips leave the game. The rest play on.
 */
export function leaveHoldem(state: HoldemState, seat: HoldemSeat): HoldemState {
  if (state.finished || !state.seats.includes(seat) || holdemOut(state, seat)) throw new Error(`${seat} isn't in this Hold'em match`);
  const next: HoldemState = {
    ...state,
    live: state.live.filter((s) => s !== seat),
    stacks: { ...state.stacks, [seat]: 0 },
    moveHistory: [...state.moveHistory, `${seat} out`],
  };
  const order = after(state.seats, state.currentPlayer);
  return proceed(next, [state.currentPlayer, ...order]); // still the same seat's turn, unless it's the one that left
}

export function applyHoldemMove(state: HoldemState, notation: string): HoldemState {
  const left = LEFT.exec(notation);
  if (left) return leaveHoldem(state, left[1] as HoldemSeat);
  const parsed = parseHoldemMove(state, notation);
  if ("error" in parsed) throw new Error(`Illegal Hold'em move ${JSON.stringify(notation)}: ${parsed.error}`);
  const action = parsed.san;
  const actor = state.currentPlayer;
  const next: HoldemState = { ...state, actedThisStreet: { ...state.actedThisStreet, [actor]: true }, moveHistory: [...state.moveHistory, action] };
  const put = (chips: number) => {
    next.stacks = { ...state.stacks, [actor]: state.stacks[actor] - chips };
    next.streetBet = { ...state.streetBet, [actor]: state.streetBet[actor] + chips };
    next.committed = { ...state.committed, [actor]: state.committed[actor] + chips };
    next.pot = state.pot + chips;
  };

  if (action === "fold") {
    next.live = state.live.filter((s) => s !== actor);
  } else if (action === "call") {
    put(Math.min(state.currentBet - state.streetBet[actor], state.stacks[actor]));
  } else if (action !== "check") {
    // "bet <amount>" or "raise <street total>": the others owe an answer again.
    const total = Number(action.split(" ")[1]);
    put(total - state.streetBet[actor]);
    next.currentBet = total;
    next.lastRaiseSize = Math.max(state.lastRaiseSize, total - state.currentBet);
    next.actedThisStreet = perSeat(state.seats, (s) => s === actor);
  }
  return proceed(next, after(state.seats, actor));
}

// ---------------------------------------------------------------- per-seat & spectator views

/** The seat a view is for, or undefined for a spectator. */
const viewer = (state: HoldemState, seat?: string) => state.seats.find((s) => s === seat);

/**
 * Pass as `seat` for someone watching a game that is still being played: no seed and no hole cards at all.
 * A hand that reached showdown still shows its cards in `lastHand`, as it does to the seats.
 */
export const HOLDEM_WATCHER = "watcher";

/**
 * Compact JSON position string.
 * - With `seat`: hides `seed` and masks the other seats' hole cards as `["??", "??"]`.
 * - With `HOLDEM_WATCHER`: hides `seed` and masks every seat's hole cards.
 * - Without `seat` (replay, saved match): includes `seed` and reveals every hand.
 */
export function holdemPosition(state: HoldemState, seat?: string): string {
  const you = viewer(state, seat);
  const masked = you || seat === HOLDEM_WATCHER;
  const hole = masked ? Object.fromEntries(Object.entries(state.hole).map(([s, cards]) => [s, s === you ? cards : ["??", "??"]])) : state.hole;
  return JSON.stringify({
    ...(masked ? {} : { seed: state.seed }),
    hands: state.maxHands,
    ...(state.seats.length > 2 ? { players: state.seats.length, live: state.live } : {}),
    hand: state.handNumber,
    street: state.street,
    button: state.button,
    toMove: state.currentPlayer,
    pot: state.pot,
    stacks: state.stacks,
    streetBet: state.streetBet,
    board: state.board,
    hole,
    ...(state.lastHand ? { lastHand: state.lastHand } : {}),
  });
}

/** "BTN/SB", "BB" and so on, for the seats that have one. */
export function holdemRole(dealt: readonly HoldemSeat[], button: HoldemSeat, seat: HoldemSeat): string {
  if (dealt.length === 2) return seat === button ? "BTN/SB" : "BB";
  return ["SB", "BB"][after(dealt, button).indexOf(seat)] ?? (seat === button ? "BTN" : "");
}

export function holdemBoardText(state: HoldemState, seat?: string): string {
  const you = viewer(state, seat);
  const dealt = state.seats.filter((s) => state.hole[s]);
  const lines = [
    `Hand ${state.handNumber}/${state.maxHands} · ${state.street.toUpperCase()} · Pot: ${state.pot} · Blinds: ${SMALL_BLIND}/${BIG_BLIND}`,
    `Board: ${state.board.length ? state.board.join(" ") : "(none yet)"}`,
    ...state.seats.map((s) => {
      if (holdemOut(state, s) && !state.hole[s]) return `${s}: out`;
      const role = holdemRole(dealt, state.button, s);
      const cards = seat !== HOLDEM_WATCHER && (!you || you === s) ? state.hole[s].join(" ") : "?? ??";
      const folded = state.seats.length > 2 && !state.live.includes(s) ? "  folded" : "";
      return `${s}${role && ` (${role})`}: [${cards}]  stack ${state.stacks[s]}  bet ${state.streetBet[s]}${folded}${state.currentPlayer === s && !state.finished ? "  <-- to act" : ""}`;
    }),
  ];
  if (state.lastHand) {
    const lh = state.lastHand;
    const who = lh.winner ? `${lh.winner} won ${lh.pot}` : `split pot (${lh.pot})`;
    lines.push(`Last hand #${lh.hand}: ${lh.reason.startsWith("side pots") ? `pot ${lh.pot}` : who} (${lh.reason})`);
  }
  return lines.join("\n");
}

export function holdemExtraView(state: HoldemState, seat?: string): Record<string, unknown> {
  const you = viewer(state, seat);
  const b = bettingBounds(state);
  return {
    hand: state.handNumber,
    maxHands: state.maxHands,
    street: state.street,
    button: state.button,
    blinds: { small: SMALL_BLIND, big: BIG_BLIND },
    pot: state.pot,
    stacks: state.stacks,
    streetBet: state.streetBet,
    ...(state.seats.length > 2 ? { inHand: state.live } : {}),
    community: state.board,
    ...(you ? { yourCards: state.hole[you] ?? null } : { holeCards: state.hole }),
    betting: {
      toCall: b.toCall,
      minBet: b.minBet,
      maxBet: b.maxBet,
      minRaiseTo: b.minRaiseTo,
      maxRaiseTo: b.maxRaiseTo,
    },
    lastHand: state.lastHand,
  };
}

export const holdemProtocol: ProtocolDefinition<HoldemState, HoldemMove> = {
  id: "holdem",
  name: "Texas Hold'em",
  initializeState: () => createHoldemState(),

  validateMove(state, move, playerId) {
    if (state.finished) return { legal: false, messages: ["The match is already over"], violations: ["GAME_OVER"] };
    if (playerId !== state.currentPlayer) return { legal: false, messages: [`It is ${state.currentPlayer}'s turn`], violations: ["WRONG_PLAYER"] };
    const parsed = parseHoldemMove(state, move?.notation ?? move);
    return "error" in parsed ? { legal: false, messages: [parsed.error], violations: ["ILLEGAL_MOVE"] } : { legal: true, messages: [], violations: [] };
  },

  applyMove: (state, move) => applyHoldemMove(state, move.notation),

  checkCompletion(state, turns) {
    if (!state.finished) return { complete: false };
    const statistics = { totalTurns: turns.length, durationMs: 0, players: {} };
    const ranked = [...state.seats].sort((a, b) => state.stacks[b] - state.stacks[a]);
    const top = state.stacks[ranked[0]];
    const tied = ranked.filter((s) => state.stacks[s] === top);
    if (tied.length > 1) {
      const reason = tied.length === state.seats.length ? `equal chip count, ${top} each` : `a tie for the chip lead, ${tied.join(" and ")} on ${top}`;
      return { complete: true, result: { outcome: "draw", reason, scores: perSeat(state.seats, (s) => (tied.includes(s) ? 1 / tied.length : 0)), statistics } };
    }
    const result: MatchResult = {
      outcome: "win",
      winnerId: ranked[0],
      ...(ranked.length === 2 ? { loserId: ranked[1] } : {}),
      reason: `chip count, ${ranked.map((s) => state.stacks[s]).join(" to ")}`,
      scores: perSeat(ranked, (s) => (s === ranked[0] ? 1 : 0)),
      statistics,
    };
    return { complete: true, result };
  },

  getNextPlayer: (state) => state.currentPlayer,
  serializeStateForBot: (state) => state,
};

// ---------------------------------------------------------------- house bots (strictly per-seat, zero peeking)

/** Strictly filtered view passed to Hold'em house bots: NO seed, NO opponent hole cards, NO undealt board cards. */
export interface HoldemBotView {
  seat: HoldemSeat;
  street: Street;
  yourCards: [string, string];
  community: string[];
  pot: number;
  myStack: number;
  /** Opponents still in the hand. */
  opponents: number;
  bounds: BettingBounds;
  legalMoves: string[];
}

export function buildHoldemBotView(state: HoldemState, seat: HoldemSeat): HoldemBotView {
  return {
    seat,
    street: state.street,
    yourCards: [...state.hole[seat]] as [string, string],
    community: [...state.board],
    pot: state.pot,
    myStack: state.stacks[seat],
    opponents: state.live.filter((s) => s !== seat).length,
    bounds: bettingBounds(state),
    legalMoves: holdemLegalMoves(state),
  };
}

/** Chen-style preflop strength scaled roughly to [0, 1]. */
function preflopStrength([c1, c2]: [string, string]): number {
  const r1 = cardRank(c1), r2 = cardRank(c2);
  const hi = Math.max(r1, r2), lo = Math.min(r1, r2);
  const suited = c1[1] === c2[1];
  const gap = hi - lo;
  if (hi === lo) return Math.min(0.95, 0.52 + (hi - 2) * 0.036);
  let score = 0.28 + (hi - 2) * 0.024 + (lo - 2) * 0.012;
  if (suited) score += 0.05;
  if (gap === 1) score += 0.04;
  else if (gap === 2) score += 0.02;
  else if (gap >= 5) score -= 0.04;
  return Math.max(0.15, Math.min(0.85, score));
}

/** Seeded Monte Carlo win+tie equity estimate against random unseen opponent hands and a random runout. */
function estimateEquity(yourCards: [string, string], community: string[], opponents: number, rollouts: number, rng: Rng): number {
  const known = new Set([...yourCards, ...community]);
  const pool = DECK.filter((c) => !known.has(c));
  const needBoard = 5 - community.length;
  const drawCount = 2 * opponents + needBoard;
  let equity = 0;

  for (let r = 0; r < rollouts; r++) {
    // Partial Fisher-Yates for `drawCount` cards.
    for (let k = 0; k < drawCount; k++) {
      const j = k + Math.floor(rng() * (pool.length - k));
      [pool[k], pool[j]] = [pool[j], pool[k]];
    }
    const board = [...community, ...pool.slice(2 * opponents, drawCount)];
    const myScore = evaluateHand([...yourCards, ...board]).score;
    let oppScore = 0;
    for (let o = 0; o < opponents; o++) oppScore = Math.max(oppScore, evaluateHand([pool[2 * o], pool[2 * o + 1], ...board]).score);
    if (myScore > oppScore) equity += 1;
    else if (myScore === oppScore) equity += 0.5;
  }
  return equity / rollouts;
}

/** A bet of `target`, or a raise to a street total of `target`, kept inside the legal range. */
function clampBetOrRaise(b: BettingBounds, target: number): string | null {
  if (b.minBet !== null && b.maxBet !== null) {
    return `bet ${Math.max(b.minBet, Math.min(b.maxBet, Math.round(target)))}`;
  }
  if (b.minRaiseTo !== null && b.maxRaiseTo !== null) {
    return `raise ${Math.max(b.minRaiseTo, Math.min(b.maxRaiseTo, Math.round(target)))}`;
  }
  return null;
}

export type HoldemBot = (state: HoldemState, timeoutMs?: number) => HoldemMove;

const wrapBot = (decide: (view: HoldemBotView) => string): HoldemBot => (state) => ({
  notation: decide(buildHoldemBotView(state, state.currentPlayer)),
});

export const holdemRandom = (rng: Rng): HoldemBot => wrapBot((view) => view.legalMoves[Math.floor(rng() * view.legalMoves.length)]);

/** Tight-Aggressive bot: hand-strength heuristic preflop & postflop, value bets strong hands, folds weak hands to pressure. */
export const holdemTag = (rng: Rng): HoldemBot => wrapBot((view) => {
  const b = view.bounds;
  let strength: number;
  if (view.community.length === 0) {
    strength = preflopStrength(view.yourCards);
  } else {
    const ev = evaluateHand([...view.yourCards, ...view.community]);
    // Map hand category (0..8) + top card tie-breaker into [0.2, 0.98].
    const topRank = (ev.score >> 16) & 15;
    strength = Math.min(0.98, 0.22 + ev.category * 0.14 + (topRank / 14) * 0.1);
  }

  strength -= 0.04 * (view.opponents - 1); // every extra hand in play makes this one less likely to be best

  const potOdds = b.toCall > 0 ? b.toCall / (b.pot + b.toCall) : 0;
  if (b.toCall === 0) {
    if (strength >= 0.62) {
      const size = strength >= 0.8 ? b.pot * 0.85 : b.pot * 0.55;
      return clampBetOrRaise(b, b.currentBet + Math.max(BIG_BLIND * 2, size)) ?? "check";
    }
    if (rng() < 0.12) return clampBetOrRaise(b, b.currentBet + Math.max(BIG_BLIND, b.pot * 0.45)) ?? "check";
    return "check";
  }

  if (strength >= 0.72 && b.minRaiseTo !== null) {
    const target = b.currentBet + Math.max(BIG_BLIND * 2, b.pot * (strength >= 0.86 ? 0.9 : 0.6));
    return clampBetOrRaise(b, target) ?? "call";
  }
  if (strength >= potOdds + 0.08) return "call";
  return "fold";
});

/** Equity Monte Carlo bot: samples unseen hands/runouts to compute true win equity and sizes bets against pot odds. */
export const holdemEquityMc = (rollouts = 80) => (rng: Rng): HoldemBot => wrapBot((view) => {
  const b = view.bounds;
  const equity = estimateEquity(view.yourCards, view.community, view.opponents, rollouts, rng);
  const potOdds = b.toCall > 0 ? b.toCall / (b.pot + b.toCall) : 0;

  if (b.toCall === 0) {
    if (equity >= 0.62) {
      const mult = equity >= 0.82 ? 1.0 : equity >= 0.72 ? 0.7 : 0.5;
      return clampBetOrRaise(b, b.currentBet + Math.max(BIG_BLIND * 2, b.pot * mult)) ?? "check";
    }
    // Occasional balanced semi-bluff when checked to.
    if (equity >= 0.35 && equity <= 0.48 && rng() < 0.15) {
      return clampBetOrRaise(b, b.currentBet + Math.max(BIG_BLIND * 2, b.pot * 0.55)) ?? "check";
    }
    return "check";
  }

  // Facing a bet/raise: raise for value on strong equity, call when positive EV, else fold.
  if (equity >= 0.70 && b.minRaiseTo !== null && rng() < 0.85) {
    const raiseAmt = equity >= 0.85 ? b.pot * 1.1 : b.pot * 0.65;
    return clampBetOrRaise(b, b.currentBet + Math.max(BIG_BLIND * 2, raiseAmt)) ?? "call";
  }
  if (equity >= potOdds + 0.04) return "call";
  return "fold";
});

export const HOLDEM_HOUSE_BOTS = {
  "random-mover": { name: "Random Mover", create: holdemRandom },
  "search-engine": { name: "Tight-Aggressive", create: holdemTag },
  "strong-engine": { name: "Equity Monte Carlo", create: holdemEquityMc(80) },
} as const;

/** A house-bot match for the demo, played the same way every time for a given seed. */
export function playHoldemDemo(id: string, seed: number, p1: keyof typeof HOLDEM_HOUSE_BOTS, p2: keyof typeof HOLDEM_HOUSE_BOTS) {
  const rng = seededRng(seed);
  const bots: PerSeat<HoldemBot> = { p1: HOLDEM_HOUSE_BOTS[p1].create(rng), p2: HOLDEM_HOUSE_BOTS[p2].create(rng) };
  let state = createHoldemState(`seed=${seed};hands=${DEFAULT_HANDS}`);
  const startPosition = holdemPosition(state);
  while (!state.finished && state.moveHistory.length < 400) {
    state = applyHoldemMove(state, bots[state.currentPlayer]!(state).notation);
  }
  const { result: r } = holdemProtocol.checkCompletion(state, []);
  return {
    id,
    game: "holdem" as const,
    seed,
    players: { p1: { name: HOLDEM_HOUSE_BOTS[p1].name }, p2: { name: HOLDEM_HOUSE_BOTS[p2].name } },
    startPosition,
    moves: state.moveHistory.map((san) => ({ san })),
    result: { winner: r?.outcome === "win" ? (r.winnerId as HoldemSeat) : null, reason: r?.reason ?? "" },
  };
}
