import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import type { BotExecutionResult, MatchState } from "../match-runner";
import { initializeMatch, processTurn, startMatch } from "../match-state-manager";
import { agentName, checkCodeBot, compileCodeBot, houseBot, webhookBot, type AgentSpec, type MoveSource } from "./agents";
import { PrivateWebhookAddressError, refuseObviouslyPrivate, servesOtherMachines, webhookGuardOn } from "./webhook-guard";
import { HOUSE_BOTS, type HouseBotId } from "../house-bots";
import { GAMES, getGame, leftMove, type GameDef, type GameId, type MoveInput, type MoveRecord } from "./games";
import { MAX_MESSAGES, MESSAGE_GAP_MS, TURN_MESSAGES, type ChatMessage } from "./chat";
import { getSettings } from "./settings";
import type { TurnView } from "./view";

/**
 * The local arena: every match runs in this process. Finished ones are written to
 * `$ARENA_DATA_DIR/matches/<id>.json` (default `.arena/`). A match in progress is written to
 * `live/<id>.json` after every ply (its seats, agents, tokens and moves), and the next process
 * resumes it: the moves are replayed and the side to move gets a fresh clock.
 * ponytail: resuming keeps the moves but not the thinking times or rejected-move counts of plies
 * played before the restart; save the turn log too if the report needs them.
 */

export const DEFAULT_TURN_TIMEOUT_MS = 120_000; // LLM agents think slowly
const MAX_PLIES = 600;

export interface Seat {
  /** "white"/"black" in chess, "x"/"o" in tic-tac-toe, "red"/"yellow" in Connect Four, "black"/"white" in Othello/Checkers/Go, "blue"/"red" in Battleship, "p1"/"p2" in Hold'em and Liar's Dice. */
  color: string;
  name: string;
  kind: AgentSpec["kind"];
  /** House seats only: which one. */
  bot?: HouseBotId;
  /** External seats only: the token an agent plays with. Never sent to the browser UI. */
  token?: string;
}

interface LiveMatch {
  id: string;
  game: GameDef;
  createdAt: string;
  turnTimeoutMs: number;
  startPosition: string;
  /** How it was set up, so it can be resumed after a restart. */
  spec: LiveFile;
  seats: Record<string, Seat>;
  state: MatchState<unknown, unknown>;
  /** Set while an external seat is on the clock. */
  pending?: { color: string; resolve: (move: MoveInput) => void };
  /** Long-poll waiters, woken on every change. */
  waiters: Set<() => void>;
  /** Illegal moves an external seat sent and got back to retry, per seat. */
  rejected: Record<string, number>;
  /** Asks the seat to move again: another seat left the table, so the position changed under it. */
  interrupt?: () => void;
  /** Aborts the current turn's call (a webhook's request), so a resign doesn't wait on it. */
  abort?: AbortController;
  /** `publicFrames`, kept until another move is played. */
  frames?: string[];
}

/** How one seat played: what the match report shows. */
export interface SeatStats {
  /** Legal moves played. */
  moves: number;
  /** Thinking time over those moves, from the start of each turn to the move. */
  totalMs: number;
  maxMs: number;
  /** Turns lost to the clock (at most one: it forfeits the game). */
  timeouts: number;
  /** Illegal moves sent by an external agent and rejected so it could retry. */
  rejected: number;
  /** Turns that ended the game for this seat: a crash, or an illegal move from a code bot or webhook. */
  forfeits: number;
}

/** A match as the UI and the API list it: no tokens, no code. */
export interface MatchSummary {
  id: string;
  game: GameId;
  createdAt: string;
  status: MatchState["status"];
  /** Keyed by seat, first mover first. */
  players: Record<string, { name: string; kind: Seat["kind"]; bot?: HouseBotId }>;
  turnTimeoutMs: number;
  toMove: string;
  /** Chess: FEN. Tic-tac-toe: 9 cells in reading order. */
  position: string;
  startPosition: string;
  moves: MoveRecord[];
  result: { outcome: string; winner: string | null; reason: string } | null;
  /** When the game ended. */
  finishedAt?: string;
  /** Whether the message board is on. */
  chat?: boolean;
  /** What was posted on it, oldest first. Absent when nothing was. */
  messages?: ChatMessage[];
  /** Per seat. Absent on games saved before 2026-11-06. */
  stats?: Record<string, SeatStats>;
  /** The tournament it was played in. */
  tournament?: string;
  /**
   * Only while a game that hides its seats' secrets from watchers is live (Hold'em), and only from `getMatch`:
   * the position after each ply as anyone may see it, the start first. `position` and `startPosition` are
   * masked the same way until the game ends; the saved match has everything.
   */
  positions?: string[];
}

// Route handlers can load this module more than once in dev; one registry per process.
const g = globalThis as typeof globalThis & { __arena?: Map<string, LiveMatch> };
const matches: Map<string, LiveMatch> = (g.__arena ??= new Map());

/**
 * How long a finished match stays in memory after it's saved, so an agent's last wait_for_turn still finds
 * it by token. After that it's read from its saved file like any other finished game.
 */
export const FINISHED_GRACE_MS = 5 * 60_000;

const dataDir = () => join(process.env.ARENA_DATA_DIR || ".arena", "matches");
const liveDir = () => join(process.env.ARENA_DATA_DIR || ".arena", "live");

/** What a match in progress needs to be rebuilt after a restart. Holds seat tokens and code: stays local. */
interface LiveFile {
  id: string;
  game: GameId;
  createdAt: string;
  turnTimeoutMs: number;
  startPosition?: string;
  agents: Record<string, AgentSpec>;
  tokens: Record<string, string>;
  moves: string[];
  chat?: boolean;
  messages?: ChatMessage[];
  tournament?: string;
}

/** One agent per seat, keyed by seat id: `white`/`black` for chess, `x`/`o` for tic-tac-toe, `red`/`yellow` for Connect Four, `black`/`white` for Othello, Checkers and Go, `blue`/`red` for Battleship, `p1`/`p2` for Hold'em and Liar's Dice. */
export interface CreateMatchInput {
  game?: GameId;
  white?: AgentSpec;
  black?: AgentSpec;
  x?: AgentSpec;
  o?: AgentSpec;
  red?: AgentSpec;
  yellow?: AgentSpec;
  blue?: AgentSpec;
  p1?: AgentSpec;
  p2?: AgentSpec;
  /** Texas Hold'em only: seats three to six, taken in order. */
  p3?: AgentSpec;
  p4?: AgentSpec;
  p5?: AgentSpec;
  p6?: AgentSpec;
  turnTimeoutMs?: number;
  /** Gives the match a message board. Default: the arena's setting. */
  chat?: boolean;
  /** A start position: a FEN for chess, 9 cells for tic-tac-toe, 42 for Connect Four, 64 for Othello/Checkers, 81 for Go, or a seed like "seed=42;hands=10" for Hold'em ("seed=42" for Liar's Dice). */
  startPosition?: string;
  /** A match to play again with the seats swapped (see `rematchSetup`); anything else sent here wins over it. */
  rematchOf?: string;
}

export interface RematchSetup {
  game: GameId;
  /** By seat. Saved games don't keep a code bot's code or a webhook's URL, so those come without. */
  seats: Record<string, { kind: Seat["kind"]; name?: string; bot?: HouseBotId }>;
  turnTimeoutMs: number;
  chat: boolean;
  startPosition?: string;
}

/**
 * The same players again, each one seat further round: with two seats the colours swap. A custom start
 * position is kept, except in hidden-information games, where the players have since seen the whole deal.
 */
export function rematchSetup(m: MatchSummary): RematchSetup {
  const game = getGame(m.game);
  const seats = Object.keys(m.players);
  return {
    game: m.game,
    seats: Object.fromEntries(seats.map((seat, i) => {
      const { name, kind, bot } = m.players[seats[(i + 1) % seats.length]];
      if (kind !== "house") return [seat, { kind, name }];
      // Games saved before 2026-12-28 have the bot's name only.
      const id = bot ?? (Object.keys(HOUSE_BOTS) as HouseBotId[]).find((b) => game.houseBotName(b) === name) ?? "search-engine";
      return [seat, { kind, bot: id, ...(name === game.houseBotName(id) ? {} : { name }) }];
    })),
    turnTimeoutMs: m.turnTimeoutMs,
    chat: !!m.chat,
    ...(!game.hidden && m.startPosition !== game.position(game.create()) ? { startPosition: m.startPosition } : {}),
  };
}

function withRematch(input: CreateMatchInput): CreateMatchInput {
  if (!input.rematchOf) return input;
  const before = getMatch(input.rematchOf);
  if (!before) throw new ArenaError(404, "MATCH_NOT_FOUND", `No match ${input.rematchOf} to play again`);
  if (input.game && input.game !== before.game) throw new ArenaError(400, "INVALID_REQUEST", `Match ${before.id} is ${before.game}; a rematch can't change the game`);
  const { seats, ...rest } = rematchSetup(before);
  const sent = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
  for (const [seat, { kind }] of Object.entries(seats)) {
    if ((kind === "code" || kind === "webhook") && !sent[seat]) {
      throw new ArenaError(400, "MISSING_SEAT", `${seat} goes to a ${kind === "code" ? "code bot, and saved games don't keep its code" : "webhook, and saved games don't keep its URL"}; send ${seat}'s agent with the rematch`);
    }
  }
  return { ...rest, ...(seats as Record<string, AgentSpec>), ...sent };
}

/**
 * Creates and starts a match. Returns its summary plus a token for each external seat. A tournament passes its id
 * and the tokens its agents already hold.
 */
export function createMatch(request: CreateMatchInput, tournament?: { id: string; tokens: Record<string, string | undefined> }): { match: MatchSummary; tokens: Record<string, string> } {
  resumeMatches();
  requireStorage();
  const input = withRematch(request);
  const game = getGame(input.game);
  const agents: Record<string, AgentSpec> = {};
  const tokens: Record<string, string> = {};
  const sent = input as Record<string, AgentSpec | undefined>;
  for (const extra of ["p3", "p4", "p5", "p6"]) {
    if (sent[extra] && !game.seats.includes(extra)) throw new ArenaError(400, "UNKNOWN_SEAT", `${game.name} has no seat ${extra}; its seats are ${game.seats.join(" and ")}`);
  }
  const min = game.minSeats ?? game.seats.length;
  // Seats are taken in order, so the last one sent says how many there are.
  const count = Math.max(min, game.seats.findLastIndex((seat) => sent[seat]) + 1);
  for (const color of game.seats.slice(0, count)) {
    const agent = sent[color];
    if (!agent) throw new ArenaError(400, "MISSING_SEAT", `${game.name} needs an agent for ${game.seats.slice(0, count).join(count > 2 ? ", " : " and ")}; ${color} is missing`);
    agents[color] = agent;
    if (agent.kind === "external") tokens[color] = tournament?.tokens[color] ?? randomUUID();
  }
  const live = launch({
    id: randomUUID().slice(0, 8),
    game: game.id as GameId,
    createdAt: new Date().toISOString(),
    turnTimeoutMs: Math.min(Math.max(input.turnTimeoutMs ?? DEFAULT_TURN_TIMEOUT_MS, 1000), 3_600_000),
    startPosition: input.startPosition,
    agents,
    tokens,
    moves: [],
    chat: input.chat ?? getSettings().chat,
    ...(tournament ? { tournament: tournament.id } : {}),
  });
  return { match: summarize(live), tokens };
}

/**
 * Loads every code bot among these agents (by seat or name) off the server's thread, and throws BAD_BOT_CODE for
 * one that doesn't load. Await it before `createMatch` or `createTournament`, which check on the server's
 * thread what this hasn't. On an arena that refuses code bots nothing is run: `customSource` says why.
 */
export async function checkCodeBots(agents: Record<string, unknown>): Promise<void> {
  if (servesOtherMachines()) return;
  for (const [who, agent] of Object.entries(agents)) {
    const a = agent as { kind?: unknown; code?: unknown } | null | undefined;
    if (a?.kind !== "code" || typeof a.code !== "string") continue;
    try {
      await checkCodeBot(a.code);
    } catch (e) {
      throw new ArenaError(400, "BAD_BOT_CODE", `${who} code bot: ${(e as Error).message}`);
    }
  }
}

/** A code bot or webhook as something that moves, or an ArenaError when this arena won't run it. */
export function customSource(agent: Extract<AgentSpec, { kind: "code" | "webhook" }>, who: string): MoveSource {
  if (agent.kind === "code") {
    // A code bot is trusted code with full access (it can reach `process` through `fetch`), so it only
    // runs on an arena this machine alone uses. ARENA_ALLOWED_HOSTS is the opt-in to serve other machines.
    if (servesOtherMachines()) {
      throw new ArenaError(403, "CODE_BOTS_LOCAL_ONLY", "Code bots run with full access to this machine, so an arena served to other machines (ARENA_ALLOWED_HOSTS is set) refuses them; use a webhook or an external agent instead");
    }
    try {
      return compileCodeBot(agent.code);
    } catch (e) {
      throw new ArenaError(400, "BAD_BOT_CODE", `${who} code bot: ${(e as Error).message}`);
    }
  }
  // The SSRF guard (on when the arena serves other machines): refuse an IP-literal or `localhost`
  // private address now; a host name is checked against what it resolves to on every call.
  if (webhookGuardOn()) {
    try {
      refuseObviouslyPrivate(new URL(agent.url));
    } catch (e) {
      if (e instanceof PrivateWebhookAddressError) throw new ArenaError(403, "WEBHOOK_PRIVATE_ADDRESS", `${who} webhook: ${e.message}`);
      throw e;
    }
  }
  return webhookBot(agent.url);
}

/** Builds a match from its live file (a new one has no moves yet), replays its moves and starts the clock. */
function launch(spec: LiveFile): LiveMatch {
  const game = getGame(spec.game);
  const sources: Record<string, MoveSource | null> = {};
  const seats: Record<string, Seat> = {};
  const taken = game.seats.filter((c) => spec.agents[c]);
  let initialState: unknown;
  try {
    initialState = game.create(spec.startPosition, taken.length);
  } catch (e) {
    throw new ArenaError(400, "BAD_START_POSITION", (e as Error).message);
  }
  if (game.protocol.checkCompletion(initialState, []).complete) {
    throw new ArenaError(400, "BAD_START_POSITION", "That position is already over");
  }

  for (const [n, color] of taken.entries()) {
    const agent = spec.agents[color];
    const seat: Seat = { color, name: agentName(agent, game), kind: agent.kind, ...(agent.kind === "house" ? { bot: agent.bot } : {}) };
    switch (agent.kind) {
      case "house": sources[color] = houseBot(game, agent.bot, Date.now() + n, () => matches.get(spec.id)!.state.gameState); break;
      case "code":
      case "webhook": sources[color] = customSource(agent, color); break;
      case "external": sources[color] = null; seat.token = spec.tokens[color]; break;
    }
    seats[color] = seat;
  }

  const init = initializeMatch(
    {
      matchId: spec.id,
      protocolId: game.protocol.id,
      initialState,
      players: taken.map((c) => ({ id: c, name: seats[c].name, botCode: seats[c].kind, position: c })),
      turnTimeoutMs: spec.turnTimeoutMs,
      maxTurns: MAX_PLIES,
      matchTimeoutMs: 0,
    },
    game.protocol,
  );
  // The position says who moves first: a start position can have the second seat to move.
  let state = startMatch({ ...init, currentPlayerId: game.protocol.getNextPlayer(initialState, "") });
  for (const san of spec.moves) {
    const left = game.leave && taken.find((c) => san === leftMove(c));
    if (left) {
      state = leaveTable(state, game, left, "resigned");
      continue;
    }
    const parsed = game.parse(state.gameState, san);
    if ("error" in parsed) throw new Error(`saved move ${san} no longer replays: ${parsed.error}`);
    state = processTurn(state, { move: parsed.move, executionTimeMs: 0, timedOut: false, violations: [] }, game.protocol);
  }

  const startPosition = game.position(initialState);
  // Persist the concrete startPosition (including any generated deck seed) so a restart replays the exact same match.
  const liveSpec = spec.startPosition ? spec : { ...spec, startPosition };
  const live: LiveMatch = {
    id: spec.id, game, spec: liveSpec, createdAt: spec.createdAt, turnTimeoutMs: spec.turnTimeoutMs,
    startPosition, seats, state, waiters: new Set(), rejected: {},
  };
  matches.set(spec.id, live);
  saveLive(live);
  void run(live, sources);
  return live;
}

let resumed = false;

/**
 * Picks up the matches a previous process left in progress. Runs once per process, on the first call
 * into the arena (and from `instrumentation.ts` at server start). A live file that no longer loads is
 * renamed to `.bad` so it isn't retried on every start.
 */
export function resumeMatches(): number {
  if (resumed) return 0;
  resumed = true;
  let files: string[] = [];
  try {
    files = readdirSync(liveDir()).filter((f) => f.endsWith(".json"));
  } catch {
    return 0; // nothing was in progress
  }
  let n = 0;
  for (const f of files) {
    const file = join(liveDir(), f);
    try {
      const spec = JSON.parse(readFileSync(file, "utf8")) as LiveFile;
      if (matches.has(spec.id)) continue; // a dev reload of this module; the match is still running
      launch(spec);
      n++;
    } catch (e) {
      console.error(`[arena] could not resume ${f}:`, e);
      try { renameSync(file, `${file}.bad`); } catch { /* leave it */ }
    }
  }
  return n;
}

/**
 * Why games can't be saved right now, or null when they can: the data folder is a file, read-only, full, or can't
 * be made. Asked before a match or tournament starts, since one that can't be saved would play, report itself
 * finished and be gone at the next start. It writes a small probe file, so the answer is kept for a few seconds.
 */
const STORAGE_CHECK_MS = 5000;
let storage: { root: string; at: number; problem: string | null } | undefined;
export function storageProblem(): string | null {
  const root = resolve(process.env.ARENA_DATA_DIR || ".arena");
  if (storage && storage.root === root && Date.now() - storage.at < STORAGE_CHECK_MS) return storage.problem;
  let problem: string | null = null;
  try {
    for (const d of [dataDir(), liveDir()]) mkdirSync(d, { recursive: true });
    const probe = join(liveDir(), `.write-test-${process.pid}`);
    writeFileSync(probe, "");
    rmSync(probe, { force: true });
  } catch (e) {
    const why = (e as NodeJS.ErrnoException).code ?? (e instanceof Error ? e.message : String(e));
    problem = `Games can't be saved in ${root} (${why}). Point ARENA_DATA_DIR (or --data) at a folder the arena can write to, then start it again.`;
    if (storage?.problem !== problem) console.error(`[arena] ${problem}`);
  }
  storage = { root, at: Date.now(), problem };
  return problem;
}

/** Throws STORAGE_UNAVAILABLE when a new game couldn't be saved. */
export function requireStorage() {
  const problem = storageProblem();
  if (problem) throw new ArenaError(503, "STORAGE_UNAVAILABLE", problem);
}

/** Write then rename, so a crash mid-write leaves the old file (or a stray `.tmp`), never half a JSON file. */
function writeAtomic(file: string, data: string) {
  writeFileSync(`${file}.tmp`, data);
  renameSync(`${file}.tmp`, file);
}

function saveLive(m: LiveMatch) {
  try {
    mkdirSync(liveDir(), { recursive: true });
    writeAtomic(join(liveDir(), `${m.id}.json`), JSON.stringify({ ...m.spec, moves: history(m) }));
  } catch (e) {
    console.error(`[arena] could not save live match ${m.id}:`, e);
  }
}

const toMove = (m: LiveMatch) => m.game.protocol.getNextPlayer(m.state.gameState, "");
const others = (m: LiveMatch, color: string) => Object.keys(m.seats).filter((c) => c !== color);
/** With three or more seats, one that resigns or forfeits leaves and the rest play on. */
const playsOn = (m: LiveMatch) => !!m.game.leave && Object.keys(m.seats).length > 2;
const history = (m: LiveMatch) => (m.state.gameState as { moveHistory: string[] }).moveHistory;

/** Takes a seat out of a match the others play on. The turn keeps a place in the list, so moves and timings stay in step. */
function leaveTable(state: MatchState<unknown, unknown>, game: GameDef, seat: string, left: "resigned" | "forfeited", exec?: BotExecutionResult<unknown>): MatchState<unknown, unknown> {
  const gameState = game.leave!(state.gameState, seat);
  const turns = [...state.turns, {
    turnNumber: state.currentTurn, playerId: seat, stateAfter: gameState, timestamp: new Date().toISOString(), legal: false, left,
    execution: exec ?? { move: null, executionTimeMs: 0, timedOut: false, violations: [] },
    validationMessages: exec?.error ? [exec.error.message] : [],
  }];
  const done = game.protocol.checkCompletion(gameState, turns);
  return {
    ...state, gameState, turns, currentTurn: state.currentTurn + 1, currentPlayerId: game.protocol.getNextPlayer(gameState, seat),
    ...(done.complete ? { status: "completed" as const, completedAt: new Date().toISOString(), result: done.result } : {}),
  };
}

async function run(m: LiveMatch, sources: Record<string, MoveSource | null>) {
  while (m.state.status === "in-progress") {
    // Let the server answer between plies: two bots that reply at once would otherwise hold the event loop all game.
    await new Promise((r) => setImmediate(r));
    if (m.state.status !== "in-progress") break; // resigned in between
    const color = toMove(m);
    const source = sources[color];
    const started = Date.now();
    const ac = (m.abort = new AbortController());
    let timer: ReturnType<typeof setTimeout> | undefined;
    let exec: BotExecutionResult<unknown>;
    try {
      const input = await Promise.race([
        source ? source(view(m, color), ac.signal) : new Promise<MoveInput>((resolve) => (m.pending = { color, resolve })),
        new Promise<never>((_, reject) => (m.interrupt = () => reject(new Interrupted()))),
        new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new TimeoutError()), m.turnTimeoutMs))),
      ]);
      // A bot that blocked the thread past the clock settles before the timer can fire: still a timeout.
      if (Date.now() - started > m.turnTimeoutMs) throw new TimeoutError();
      const parsed = m.game.parse(m.state.gameState, input);
      exec =
        "move" in parsed
          ? { move: parsed.move, executionTimeMs: Date.now() - started, timedOut: false, violations: [] }
          : { move: null, executionTimeMs: Date.now() - started, timedOut: false, violations: [], error: { type: "validation-error", message: parsed.error } };
    } catch (e) {
      if (e instanceof Interrupted) continue; // `finally` still runs; ask again with the new position and a fresh clock
      const timedOut = e instanceof TimeoutError;
      exec = {
        move: null,
        executionTimeMs: Date.now() - started,
        timedOut,
        violations: [],
        error: { type: timedOut ? "timeout" : "runtime-error", message: timedOut ? `No move within ${m.turnTimeoutMs / 1000}s` : String((e as Error)?.message ?? e) },
      };
    } finally {
      clearTimeout(timer);
      ac.abort();
      m.pending = undefined;
      m.interrupt = undefined;
      m.abort = undefined;
    }
    if (m.state.status !== "in-progress") break; // resigned while on the clock
    m.state = exec.error && playsOn(m) ? leaveTable(m.state, m.game, color, "forfeited", exec) : processTurn(m.state, exec, m.game.protocol);
    if (m.state.status === "in-progress") saveLive(m);
    wake(m);
  }
  for (const source of Object.values(sources)) source?.close?.(); // a code bot's worker thread
  persist(m);
}

class TimeoutError extends Error {}
class Interrupted extends Error {}

function wake(m: LiveMatch) {
  for (const w of m.waiters) w();
  m.waiters.clear();
}

function persist(m: LiveMatch) {
  try {
    mkdirSync(dataDir(), { recursive: true });
    writeAtomic(join(dataDir(), `${m.id}.json`), JSON.stringify(summarize(m), null, 2));
    rmSync(join(liveDir(), `${m.id}.json`), { force: true });
    // Saved, so it can leave memory (only once saved: a failed write keeps the game here).
    setTimeout(() => matches.get(m.id) === m && matches.delete(m.id), FINISHED_GRACE_MS).unref?.();
  } catch (e) {
    console.error(`[arena] could not save match ${m.id}:`, e);
  }
}

function result(m: LiveMatch): MatchSummary["result"] {
  const r = m.state.result;
  return r ? { outcome: r.outcome, winner: r.winnerId ?? null, reason: r.reason } : null;
}

/**
 * Every position of a live match as anyone may see it: the start, then one per ply. A watcher can't replay a game
 * whose start position (the deck's seed) is kept from them, so the arena replays it and masks each step.
 */
function publicFrames(m: LiveMatch, moves: string[]): string[] {
  if (m.frames?.length === moves.length + 1) return m.frames;
  const game = m.game;
  let state = game.create(m.startPosition);
  const frames = [game.publicPosition!(state)];
  for (const san of moves) {
    const left = game.leave && Object.keys(m.seats).find((s) => san === leftMove(s));
    if (left) state = game.leave!(state, left);
    else {
      const parsed = game.parse(state, san);
      if ("error" in parsed) throw new Error(`move ${san} of match ${m.id} doesn't replay: ${parsed.error}`);
      state = game.protocol.applyMove(state, parsed.move, game.protocol.getNextPlayer(state, ""));
    }
    frames.push(game.publicPosition!(state));
  }
  return (m.frames = frames);
}

/** `frames`: include `positions` for a live game that hides its secrets from watchers (the match page's replay). */
export function summarize(m: LiveMatch, { frames = false } = {}): MatchSummary {
  const played = m.state.turns.filter((t) => t.legal || t.left);
  const moves = history(m);
  // Hands stay hidden from watchers while the game is on. Once it ends (and in the saved file) everything shows.
  const masked = m.state.status === "in-progress" && !!m.game.publicPosition;
  return {
    id: m.id,
    game: m.game.id as GameId,
    createdAt: m.createdAt,
    status: m.state.status,
    players: Object.fromEntries(Object.keys(m.seats).map((c) => [c, { name: m.seats[c].name, kind: m.seats[c].kind, bot: m.seats[c].bot }])),
    turnTimeoutMs: m.turnTimeoutMs,
    toMove: toMove(m),
    position: masked ? m.game.publicPosition!(m.state.gameState) : m.game.position(m.state.gameState),
    startPosition: masked ? publicFrames(m, moves)[0] : m.startPosition,
    ...(masked && frames ? { positions: publicFrames(m, moves) } : {}),
    // Moves replayed after a restart lost their timing: spec.moves holds exactly those.
    moves: played.map((t, i) => ({ ...(t.left ? { san: moves[i] } : m.game.record(t.execution.move, moves[i])), ...(!t.left && i >= m.spec.moves.length ? { ms: t.execution.executionTimeMs } : {}) })),
    result: result(m),
    chat: !!m.spec.chat,
    ...(m.spec.messages?.length ? { messages: m.spec.messages } : {}),
    ...(m.state.completedAt ? { finishedAt: m.state.completedAt } : {}),
    stats: Object.fromEntries(Object.keys(m.seats).map((c) => [c, seatStats(m, c)])),
    ...(m.spec.tournament ? { tournament: m.spec.tournament } : {}),
  };
}

function seatStats(m: LiveMatch, seat: string): SeatStats {
  const turns = m.state.turns.filter((t) => t.playerId === seat);
  const played = turns.filter((t) => t.legal);
  const times = played.map((t) => t.execution.executionTimeMs);
  return {
    moves: played.length,
    totalMs: times.reduce((a, b) => a + b, 0),
    maxMs: Math.max(0, ...times),
    timeouts: turns.filter((t) => t.execution.timedOut).length,
    rejected: m.rejected[seat] ?? 0,
    forfeits: turns.filter((t) => !t.legal && !t.execution.timedOut && t.left !== "resigned").length,
  };
}

function view(m: LiveMatch, you: string): TurnView {
  const { gameState } = m.state;
  const finished = m.state.status !== "in-progress";
  const yourTurn = !finished && toMove(m) === you;
  // Pass `you` while the match is in progress so hidden-information games filter out secret opponent state;
  // once finished, omit the seat so both sides see the full final board.
  const seat = finished ? undefined : you;
  const moves = seat && m.game.visibleHistory ? m.game.visibleHistory(gameState, seat) : history(m);
  return {
    matchId: m.id,
    game: m.game.id as GameId,
    rules: m.game.rules,
    status: finished ? "finished" : yourTurn ? "your-turn" : "waiting",
    you,
    toMove: toMove(m),
    position: m.game.position(gameState, seat),
    ...m.game.extraView?.(gameState, seat),
    board: m.game.board(gameState, seat),
    legalMoves: yourTurn ? m.game.legalMoves(gameState) : [],
    moveHistory: moves,
    lastMove: moves.at(-1) ?? null,
    opponent: others(m, you).map((c) => m.seats[c].name).join(", "),
    players: Object.fromEntries(Object.values(m.seats).map((s) => [s.color, s.name])),
    ...(!finished && m.game.isOut?.(gameState, you) ? { out: true } : {}),
    turnTimeoutMs: m.turnTimeoutMs,
    ...(m.spec.chat ? { messages: (m.spec.messages ?? []).slice(-TURN_MESSAGES) } : {}),
    result: result(m),
  };
}

export class ArenaError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

function seatFor(matchId: string, token: string): { m: LiveMatch; color: string } {
  resumeMatches();
  const m = matches.get(matchId);
  if (!m) throw new ArenaError(404, "MATCH_NOT_FOUND", `No live match ${matchId}`);
  const color = Object.keys(m.seats).find((c) => m.seats[c].token && m.seats[c].token === token);
  if (!color) throw new ArenaError(403, "BAD_SEAT_TOKEN", "That token doesn't hold a seat in this match");
  return { m, color };
}

/**
 * Long-polls until it's this seat's turn or the game ends, or `waitMs` passes, then returns the view.
 * Agents call this in a loop: wait, move, wait.
 */
export async function waitForTurn(matchId: string, token: string, waitMs = 25_000): Promise<TurnView> {
  const { m, color } = seatFor(matchId, token);
  const deadline = Date.now() + Math.min(Math.max(waitMs, 0), 60_000);
  for (;;) {
    const v = view(m, color);
    // A seat's own clock starts when run() asks for its move, so wait for `pending` before calling it its turn.
    const ready = v.status === "finished" || (v.status === "your-turn" && m.pending?.color === color);
    const left = deadline - Date.now();
    if (ready || left <= 0) return ready ? v : { ...v, status: v.status === "your-turn" ? "waiting" : v.status };
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, Math.min(left, 250)); // also re-check: run() sets `pending` after waking
      m.waiters.add(() => { clearTimeout(t); resolve(); });
    });
  }
}

/** Plays a move for an external seat. An illegal move is rejected (the clock keeps running) so the agent can retry. */
export function submitMove(matchId: string, token: string, input: MoveInput): { san: string } {
  const { m, color } = seatFor(matchId, token);
  if (m.state.status !== "in-progress") throw new ArenaError(409, "GAME_OVER", "The game is over");
  if (m.pending?.color !== color) throw new ArenaError(409, "NOT_YOUR_TURN", `It's ${toMove(m)}'s move`);
  const parsed = m.game.parse(m.state.gameState, input);
  if ("error" in parsed) {
    m.rejected[color] = (m.rejected[color] ?? 0) + 1;
    throw new ArenaError(422, "ILLEGAL_MOVE", parsed.error);
  }
  const { resolve } = m.pending;
  m.pending = undefined; // taken now, so a second move or an early wait can't see a stale turn
  resolve(input); // run() applies it on its next tick; wait_for_turn shows the result
  return { san: parsed.san };
}

/** Resolves when a match ends, with how it ended; null when there's no such match. */
export async function whenOver(matchId: string): Promise<MatchSummary | null> {
  resumeMatches();
  const m = matches.get(matchId);
  if (!m) return getMatch(matchId);
  while (m.state.status === "in-progress") await new Promise<void>((resolve) => m.waiters.add(resolve));
  return summarize(m);
}

function liveMatch(matchId: string): LiveMatch {
  resumeMatches();
  const m = matches.get(matchId);
  if (!m) throw new ArenaError(404, "MATCH_NOT_FOUND", `No live match ${matchId}`);
  if (m.state.status !== "in-progress") throw new ArenaError(409, "GAME_OVER", "The game is over");
  return m;
}

/** Turns a live match's message board on or off. What was posted stays. */
export function setChat(matchId: string, enabled: boolean): boolean {
  const m = liveMatch(matchId);
  m.spec.chat = enabled;
  saveLive(m);
  return enabled;
}

/** Posts to a live match's message board: as a seat with its token, else as a spectator. */
export function postMessage(matchId: string, text: string, by: { token?: string; name?: string }): ChatMessage {
  const from = by.token ? seatFor(matchId, by.token).color : "spectator";
  const m = liveMatch(matchId);
  if (!m.spec.chat) throw new ArenaError(403, "CHAT_OFF", "This match's message board is off");
  const messages = (m.spec.messages ??= []);
  if (messages.length >= MAX_MESSAGES) throw new ArenaError(409, "CHAT_FULL", `The message board holds ${MAX_MESSAGES} messages and is full`);
  const last = messages.findLast((x) => x.from === from);
  if (last && Date.now() - Date.parse(last.at) < MESSAGE_GAP_MS) throw new ArenaError(429, "CHAT_TOO_FAST", "One message a second; try again in a moment");
  const message = { at: new Date().toISOString(), from, name: from === "spectator" ? by.name || "Spectator" : m.seats[from].name, text, ply: history(m).length };
  messages.push(message);
  saveLive(m);
  return message;
}

/** Ends the game in the other side's favour, or with three or more seats takes this one out while the rest play on. */
export function resign(matchId: string, token: string): TurnView {
  const { m, color } = seatFor(matchId, token);
  if (m.state.status !== "in-progress") throw new ArenaError(409, "GAME_OVER", "The game is over");
  if (playsOn(m)) {
    if (m.game.isOut?.(m.state.gameState, color)) throw new ArenaError(409, "GAME_OVER", "You're already out of this match");
    m.state = leaveTable(m.state, m.game, color, "resigned");
    if (m.state.status === "in-progress") saveLive(m);
    else persist(m);
    m.pending = undefined; // now, so no move lands on the turn that's being called off
    m.interrupt?.(); // whoever is thinking gets the new position
    wake(m);
    return view(m, color);
  }
  const [winner] = others(m, color);
  m.state = {
    ...m.state,
    status: "completed",
    completedAt: new Date().toISOString(),
    result: { outcome: "win", winnerId: winner, loserId: color, reason: "resignation", scores: { [winner]: 1, [color]: 0 }, statistics: { totalTurns: m.state.turns.length, durationMs: 0, players: {} } },
  };
  const pending = m.pending;
  m.pending = undefined;
  pending?.resolve("resign"); // unblocks run(); its processTurn is skipped because the status changed
  m.abort?.abort(); // stop the opponent's in-flight webhook call
  persist(m); // now, not when the opponent's call returns: a restart in between would resume the game
  wake(m);
  return view(m, color);
}

/** Matches saved before v0.3 were chess-only, with `white`/`black`/`fen`/`startFen` fields. */
type SavedV2 = Omit<MatchSummary, "game" | "players" | "position" | "startPosition"> & {
  white: MatchSummary["players"][string];
  black: MatchSummary["players"][string];
  fen: string;
  startFen: string;
};
function upgrade(s: MatchSummary | SavedV2): MatchSummary {
  if ("game" in s) return s;
  const { white, black, fen, startFen, ...rest } = s;
  return { ...rest, game: "chess", players: { white, black }, position: fen, startPosition: startFen };
}

/**
 * Enough of a saved match for the list, the pages and the leaderboard to read it. A file in the folder that parses
 * but isn't one (hand-edited, copied in, half of something else) is skipped like one that doesn't parse.
 */
function isSavedMatch(s: unknown): s is MatchSummary {
  if (!s || typeof s !== "object") return false;
  const m = s as Partial<MatchSummary>;
  const players = m.players && typeof m.players === "object" ? Object.values(m.players) : [];
  return (
    typeof m.id === "string" && typeof m.createdAt === "string" && typeof m.status === "string" &&
    typeof m.game === "string" && m.game in GAMES &&
    players.length >= 2 && players.every((p) => !!p && typeof p.name === "string") &&
    typeof m.position === "string" && Array.isArray(m.moves) && m.moves.every((mv) => !!mv && typeof mv.san === "string") &&
    (m.result == null || (typeof m.result === "object" && typeof m.result.reason === "string"))
  );
}

function readSaved(file: string): MatchSummary {
  const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
  const saved = raw && typeof raw === "object" ? upgrade(raw as MatchSummary | SavedV2) : raw;
  if (!isSavedMatch(saved)) throw new Error("not a saved match");
  return saved;
}

/** Files already reported as unreadable, so a list that runs on every page load says it once. */
const skipped = new Set<string>();

// Saved games parsed once and kept while the file is unchanged: listing stats each file instead of parsing it.
const savedCache = new Map<string, { mtimeMs: number; size: number; summary: MatchSummary }>();

function readSavedCached(file: string): MatchSummary {
  const { mtimeMs, size } = statSync(file);
  const hit = savedCache.get(file);
  if (hit && hit.mtimeMs === mtimeMs && hit.size === size) return hit.summary;
  const summary = readSaved(file);
  savedCache.set(file, { mtimeMs, size, summary });
  return summary;
}

export function getMatch(id: string): MatchSummary | null {
  resumeMatches();
  const m = matches.get(id);
  if (m) return summarize(m, { frames: true });
  // The id comes from a URL. Only letters, digits, _ and - survive, and the path must still be inside the folder.
  const folder = resolve(dataDir());
  const file = resolve(folder, `${id.replace(/[^\w-]/g, "")}.json`);
  if (!file.startsWith(folder + sep)) return null;
  try {
    return readSaved(file);
  } catch {
    return null;
  }
}

/**
 * The board as text for a match still in memory, as someone watching sees it: everything, except in a live game
 * that hides its seats' secrets from watchers (Hold'em). Spectators only: never send it to a seat.
 */
export function spectatorBoard(id: string): string | null {
  const m = matches.get(id);
  if (!m) return null;
  const live = m.state.status === "in-progress" && m.game.publicBoard;
  return live ? m.game.publicBoard!(m.state.gameState) : m.game.board(m.state.gameState);
}

/**
 * Live matches plus saved ones, newest first.
 * ponytail: still one stat per saved game per call; paginate if a history ever reaches tens of thousands.
 */
export function listMatches(): MatchSummary[] {
  resumeMatches();
  const all = new Map<string, MatchSummary>();
  const seen = new Set<string>();
  try {
    for (const f of readdirSync(dataDir())) {
      if (!f.endsWith(".json")) continue;
      const file = join(dataDir(), f);
      seen.add(file);
      try {
        const s = readSavedCached(file);
        all.set(s.id, s);
      } catch (e) {
        // Skip it: one bad file mustn't take the list, the Matches page and the leaderboard down with it.
        if (!skipped.has(file)) console.error(`[arena] skipping ${f} in the saved matches: ${e instanceof Error ? e.message : e}`);
        skipped.add(file);
      }
    }
  } catch { /* no saved matches yet */ }
  for (const file of savedCache.keys()) if (!seen.has(file)) savedCache.delete(file);
  for (const m of matches.values()) all.set(m.id, summarize(m));
  return [...all.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
