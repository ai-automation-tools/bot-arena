import type { MatchResult, ProtocolDefinition } from "../match-runner";
import { seededRng, type Rng } from "../house-bots";

/**
 * Heads-up No-Limit Texas Hold'em for Bot Arena. Seats are `"p1"` and `"p2"`.
 *
 * A match is a fixed number of hands (default 10) starting at 1,000 chips each with 5/10 blinds.
 * Every hand's 52-card deck is shuffled from the match seed and hand number, so a match replays
 * identically from its startPosition. In heads-up play the Button posts the Small Blind (5) and
 * acts first preflop; the Big Blind (10) acts first on the flop, turn and river. Actions are
 * `fold`, `check`, `call`, `bet <amount>`, and `raise <total>` (plus `all-in` alias). Each seat's
 * turn view hides the match seed and the opponent's hole cards until the match finishes.
 */

export type HoldemSeat = "p1" | "p2";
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
  winner: HoldemSeat | null;
  pot: number;
  reason: string;
  showdown: {
    board: string[];
    p1: { cards: [string, string]; rank: string };
    p2: { cards: [string, string]; rank: string };
  } | null;
}

export interface HoldemState {
  seed: number;
  maxHands: number;
  handNumber: number;
  button: HoldemSeat;
  currentPlayer: HoldemSeat;
  street: Street;
  stacks: Record<HoldemSeat, number>;
  pot: number;
  streetBet: Record<HoldemSeat, number>;
  currentBet: number;
  lastRaiseSize: number;
  actedThisStreet: Record<HoldemSeat, boolean>;
  /** Visible community cards on the current street (0, 3, 4 or 5). */
  board: string[];
  /** All 5 pre-shuffled community cards for this hand (hidden until their street is dealt). */
  deckBoard: [string, string, string, string, string];
  hole: Record<HoldemSeat, [string, string]>;
  lastHand: HandSummary | null;
  finished: boolean;
  moveHistory: string[];
}

export interface HoldemMove {
  notation: string;
}

const otherSeat = (s: HoldemSeat): HoldemSeat => (s === "p1" ? "p2" : "p1");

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

function resolveShowdown(
  seed: number,
  maxHands: number,
  handNumber: number,
  button: HoldemSeat,
  stacks: Record<HoldemSeat, number>,
  pot: number,
  hole: Record<HoldemSeat, [string, string]>,
  deckBoard: [string, string, string, string, string],
  moveHistory: string[],
): HoldemState {
  const e1 = evaluateHand([...hole.p1, ...deckBoard]);
  const e2 = evaluateHand([...hole.p2, ...deckBoard]);
  const nextStacks = { ...stacks };
  let winner: HoldemSeat | null = null;
  let reason: string;

  if (e1.score > e2.score) {
    winner = "p1";
    nextStacks.p1 += pot;
    reason = e1.name;
  } else if (e2.score > e1.score) {
    winner = "p2";
    nextStacks.p2 += pot;
    reason = e2.name;
  } else {
    const half = Math.floor(pot / 2);
    const odd = pot % 2;
    const oop = otherSeat(button);
    nextStacks.p1 += half + (oop === "p1" ? odd : 0);
    nextStacks.p2 += half + (oop === "p2" ? odd : 0);
    reason = `split pot (${e1.name})`;
  }

  const lastHand: HandSummary = {
    hand: handNumber,
    winner,
    pot,
    reason,
    showdown: {
      board: [...deckBoard],
      p1: { cards: [...hole.p1] as [string, string], rank: e1.name },
      p2: { cards: [...hole.p2] as [string, string], rank: e2.name },
    },
  };

  if (nextStacks.p1 === 0 || nextStacks.p2 === 0 || handNumber >= maxHands) {
    return {
      seed,
      maxHands,
      handNumber,
      button,
      currentPlayer: button,
      street: "showdown",
      stacks: nextStacks,
      pot: 0,
      streetBet: { p1: 0, p2: 0 },
      currentBet: 0,
      lastRaiseSize: BIG_BLIND,
      actedThisStreet: { p1: true, p2: true },
      board: [...deckBoard],
      deckBoard,
      hole,
      lastHand,
      finished: true,
      moveHistory,
    };
  }
  return dealHand(seed, maxHands, handNumber + 1, otherSeat(button), nextStacks, lastHand, moveHistory);
}

function dealHand(
  seed: number,
  maxHands: number,
  handNumber: number,
  button: HoldemSeat,
  startStacks: Record<HoldemSeat, number>,
  lastHand: HandSummary | null,
  moveHistory: string[],
): HoldemState {
  const deck = shuffleDeck(seed, handNumber);
  const sbSeat = button;
  const bbSeat = otherSeat(button);
  const hole: Record<HoldemSeat, [string, string]> = {
    [sbSeat]: [deck[0], deck[2]],
    [bbSeat]: [deck[1], deck[3]],
  } as Record<HoldemSeat, [string, string]>;
  const deckBoard: [string, string, string, string, string] = [deck[4], deck[5], deck[6], deck[7], deck[8]];

  const stacks = { ...startStacks };
  const sbPosted = Math.min(SMALL_BLIND, stacks[sbSeat]);
  const bbPosted = Math.min(BIG_BLIND, stacks[bbSeat]);
  stacks[sbSeat] -= sbPosted;
  stacks[bbSeat] -= bbPosted;
  const streetBet: Record<HoldemSeat, number> = { [sbSeat]: sbPosted, [bbSeat]: bbPosted } as Record<HoldemSeat, number>;
  let pot = sbPosted + bbPosted;

  // If a player is already all-in on the blind and no further betting is possible, refund uncallable blind excess and run out.
  if (stacks[sbSeat] === 0 || (stacks[bbSeat] === 0 && sbPosted >= bbPosted)) {
    const matched = Math.min(sbPosted, bbPosted);
    if (sbPosted > matched) { stacks[sbSeat] += sbPosted - matched; pot -= sbPosted - matched; }
    if (bbPosted > matched) { stacks[bbSeat] += bbPosted - matched; pot -= bbPosted - matched; }
    return resolveShowdown(seed, maxHands, handNumber, button, stacks, pot, hole, deckBoard, moveHistory);
  }

  return {
    seed,
    maxHands,
    handNumber,
    button,
    currentPlayer: sbSeat, // Heads-up: Button/SB acts first preflop.
    street: "preflop",
    stacks,
    pot,
    streetBet,
    currentBet: Math.max(sbPosted, bbPosted),
    lastRaiseSize: BIG_BLIND,
    actedThisStreet: { p1: false, p2: false },
    board: [],
    deckBoard,
    hole,
    lastHand,
    finished: false,
    moveHistory,
  };
}

function parseStartSpec(start?: string): { seed: number; maxHands: number } {
  if (start === undefined || start.trim() === "") {
    return { seed: (Math.floor(Math.random() * 0x7fffffff) + 1) >>> 0, maxHands: DEFAULT_HANDS };
  }
  const s = start.trim();
  // JSON position string (saved match / replay / resume).
  if (s.startsWith("{")) {
    let parsed: { seed?: unknown; hands?: unknown };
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
    return { seed: parsed.seed, maxHands: hands };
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

export function createHoldemState(start?: string): HoldemState {
  const { seed, maxHands } = parseStartSpec(start);
  return dealHand(seed, maxHands, 1, "p1", { p1: START_STACK, p2: START_STACK }, null, []);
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
  const opp = otherSeat(actor);
  const stack = state.stacks[actor];
  const myBet = state.streetBet[actor];
  const toCall = Math.max(0, state.streetBet[opp] - myBet);

  if (state.finished) {
    return { toCall: 0, pot: state.pot, stack, currentBet: 0, minBet: null, maxBet: null, minRaiseTo: null, maxRaiseTo: null };
  }
  if (state.currentBet === 0) {
    const minBet = stack > 0 ? Math.min(BIG_BLIND, stack) : null;
    const maxBet = stack > 0 ? stack : null;
    return { toCall: 0, pot: state.pot, stack, currentBet: 0, minBet, maxBet, minRaiseTo: null, maxRaiseTo: null };
  }
  const canRaise = stack > toCall;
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

function advanceStreet(state: HoldemState, moveHistory: string[]): HoldemState {
  if (state.stacks.p1 === 0 || state.stacks.p2 === 0 || state.street === "river") {
    return resolveShowdown(state.seed, state.maxHands, state.handNumber, state.button, state.stacks, state.pot, state.hole, state.deckBoard, moveHistory);
  }
  const nextStreet: Street = state.street === "preflop" ? "flop" : state.street === "flop" ? "turn" : "river";
  const count = nextStreet === "flop" ? 3 : nextStreet === "turn" ? 4 : 5;
  return {
    ...state,
    street: nextStreet,
    board: state.deckBoard.slice(0, count),
    currentPlayer: otherSeat(state.button), // Postflop: Big Blind (out of position) acts first.
    streetBet: { p1: 0, p2: 0 },
    currentBet: 0,
    lastRaiseSize: BIG_BLIND,
    actedThisStreet: { p1: false, p2: false },
    moveHistory,
  };
}

export function applyHoldemMove(state: HoldemState, notation: string): HoldemState {
  const parsed = parseHoldemMove(state, notation);
  if ("error" in parsed) throw new Error(`Illegal Hold'em move ${JSON.stringify(notation)}: ${parsed.error}`);
  const action = parsed.san;
  const actor = state.currentPlayer;
  const opp = otherSeat(actor);
  const moveHistory = [...state.moveHistory, action];
  const stacks = { ...state.stacks };
  const streetBet = { ...state.streetBet };
  const acted = { ...state.actedThisStreet };
  let pot = state.pot;

  if (action === "fold") {
    stacks[opp] += pot;
    const lastHand: HandSummary = { hand: state.handNumber, winner: opp, pot, reason: "fold", showdown: null };
    if (stacks.p1 === 0 || stacks.p2 === 0 || state.handNumber >= state.maxHands) {
      return {
        ...state,
        stacks,
        pot: 0,
        streetBet: { p1: 0, p2: 0 },
        currentBet: 0,
        actedThisStreet: { p1: true, p2: true },
        lastHand,
        finished: true,
        moveHistory,
      };
    }
    return dealHand(state.seed, state.maxHands, state.handNumber + 1, otherSeat(state.button), stacks, lastHand, moveHistory);
  }

  if (action === "check") {
    acted[actor] = true;
    const next: HoldemState = { ...state, actedThisStreet: acted, currentPlayer: opp, moveHistory };
    return acted[opp] ? advanceStreet(next, moveHistory) : next;
  }

  if (action === "call") {
    const toCall = Math.max(0, streetBet[opp] - streetBet[actor]);
    const put = Math.min(toCall, stacks[actor]);
    stacks[actor] -= put;
    streetBet[actor] += put;
    pot += put;
    // Refund uncallable overbet if actor called all-in for less than opponent's bet.
    if (streetBet[actor] < streetBet[opp]) {
      const excess = streetBet[opp] - streetBet[actor];
      stacks[opp] += excess;
      streetBet[opp] -= excess;
      pot -= excess;
    }
    acted[actor] = true;
    const next: HoldemState = { ...state, stacks, streetBet, pot, currentBet: streetBet[actor], actedThisStreet: acted, currentPlayer: opp, moveHistory };
    if (stacks.p1 === 0 || stacks.p2 === 0) {
      return resolveShowdown(state.seed, state.maxHands, state.handNumber, state.button, stacks, pot, state.hole, state.deckBoard, moveHistory);
    }
    return acted[opp] ? advanceStreet(next, moveHistory) : next;
  }

  if (action.startsWith("bet ")) {
    const amt = Number(action.slice(4));
    stacks[actor] -= amt;
    streetBet[actor] += amt;
    pot += amt;
    acted[actor] = true;
    acted[opp] = false;
    return {
      ...state,
      stacks,
      streetBet,
      pot,
      currentBet: streetBet[actor],
      lastRaiseSize: Math.max(BIG_BLIND, amt),
      actedThisStreet: acted,
      currentPlayer: opp,
      moveHistory,
    };
  }

  // raise <total>
  const raiseTo = Number(action.slice(6));
  const added = raiseTo - streetBet[actor];
  const raiseDelta = raiseTo - state.currentBet;
  stacks[actor] -= added;
  streetBet[actor] = raiseTo;
  pot += added;
  acted[actor] = true;
  acted[opp] = false;
  return {
    ...state,
    stacks,
    streetBet,
    pot,
    currentBet: raiseTo,
    lastRaiseSize: Math.max(state.lastRaiseSize, raiseDelta),
    actedThisStreet: acted,
    currentPlayer: opp,
    moveHistory,
  };
}

// ---------------------------------------------------------------- per-seat & spectator views

/**
 * Compact JSON position string.
 * - With `seat`: hides `seed` and masks the opponent's hole cards as `["??", "??"]`.
 * - Without `seat` (spectator, replay, saved match): includes `seed` and reveals both hands.
 */
export function holdemPosition(state: HoldemState, seat?: string): string {
  const isSeat = seat === "p1" || seat === "p2";
  const hole = isSeat
    ? { p1: seat === "p1" ? state.hole.p1 : ["??", "??"], p2: seat === "p2" ? state.hole.p2 : ["??", "??"] }
    : state.hole;
  return JSON.stringify({
    ...(isSeat ? {} : { seed: state.seed }),
    hands: state.maxHands,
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

export function holdemBoardText(state: HoldemState, seat?: string): string {
  const isSeat = seat === "p1" || seat === "p2";
  const cards = (s: HoldemSeat) => (!isSeat || seat === s ? state.hole[s].join(" ") : "?? ??");
  const role = (s: HoldemSeat) => (state.button === s ? "BTN/SB" : "BB");
  const boardStr = state.board.length ? state.board.join(" ") : "(none yet)";
  const lines = [
    `Hand ${state.handNumber}/${state.maxHands} · ${state.street.toUpperCase()} · Pot: ${state.pot} · Blinds: ${SMALL_BLIND}/${BIG_BLIND}`,
    `Board: ${boardStr}`,
    `p1 (${role("p1")}): [${cards("p1")}]  stack ${state.stacks.p1}  bet ${state.streetBet.p1}${state.currentPlayer === "p1" && !state.finished ? "  <-- to act" : ""}`,
    `p2 (${role("p2")}): [${cards("p2")}]  stack ${state.stacks.p2}  bet ${state.streetBet.p2}${state.currentPlayer === "p2" && !state.finished ? "  <-- to act" : ""}`,
  ];
  if (state.lastHand) {
    const lh = state.lastHand;
    const who = lh.winner ? `${lh.winner} won ${lh.pot}` : `split pot (${lh.pot})`;
    lines.push(`Last hand #${lh.hand}: ${who} (${lh.reason})`);
  }
  return lines.join("\n");
}

export function holdemExtraView(state: HoldemState, seat?: string): Record<string, unknown> {
  const isSeat = seat === "p1" || seat === "p2";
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
    community: state.board,
    ...(isSeat ? { yourCards: state.hole[seat] } : { holeCards: state.hole }),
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
    const { p1, p2 } = state.stacks;
    if (p1 === p2) {
      return { complete: true, result: { outcome: "draw", reason: `equal chip count, ${p1} each`, scores: { p1: 0.5, p2: 0.5 }, statistics } };
    }
    const [winner, loser] = p1 > p2 ? (["p1", "p2"] as const) : (["p2", "p1"] as const);
    const result: MatchResult = {
      outcome: "win",
      winnerId: winner,
      loserId: loser,
      reason: `chip count, ${Math.max(p1, p2)} to ${Math.min(p1, p2)}`,
      scores: { [winner]: 1, [loser]: 0 },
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
  oppStack: number;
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
    oppStack: state.stacks[otherSeat(seat)],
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

/** Seeded Monte Carlo win+tie equity estimate against a random unseen opponent hand and random runout. */
function estimateEquity(yourCards: [string, string], community: string[], rollouts: number, rng: Rng): number {
  const known = new Set([...yourCards, ...community]);
  const pool = DECK.filter((c) => !known.has(c));
  const needBoard = 5 - community.length;
  const drawCount = 2 + needBoard;
  let equity = 0;

  for (let r = 0; r < rollouts; r++) {
    // Partial Fisher-Yates for `drawCount` cards.
    for (let k = 0; k < drawCount; k++) {
      const j = k + Math.floor(rng() * (pool.length - k));
      [pool[k], pool[j]] = [pool[j], pool[k]];
    }
    const board = [...community, ...pool.slice(2, drawCount)];
    const myScore = evaluateHand([...yourCards, ...board]).score;
    const oppScore = evaluateHand([pool[0], pool[1], ...board]).score;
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
  const equity = estimateEquity(view.yourCards, view.community, rollouts, rng);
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
  const bots = { p1: HOLDEM_HOUSE_BOTS[p1].create(rng), p2: HOLDEM_HOUSE_BOTS[p2].create(rng) };
  let state = createHoldemState(`seed=${seed};hands=${DEFAULT_HANDS}`);
  const startPosition = holdemPosition(state);
  while (!state.finished && state.moveHistory.length < 400) {
    state = applyHoldemMove(state, bots[state.currentPlayer](state).notation);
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
