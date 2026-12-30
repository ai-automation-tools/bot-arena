import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentName, type AgentSpec } from "./agents";
import { ArenaError, createMatch, customSource, requireStorage, DEFAULT_TURN_TIMEOUT_MS, getMatch, whenOver, type CreateMatchInput } from "./arena";
import { getGame, type GameId } from "./games";
import { getSettings } from "./settings";

/**
 * Tournaments: one game, two to eight entrants, a round robin or a knockout bracket. Each pairing is played as
 * ordinary matches, so replays, downloads and the leaderboard cover them. An external entrant gets one token,
 * which is also its seat token in every match: it calls `nextMatch`, plays, and calls it again.
 * Kept in `$ARENA_DATA_DIR/tournaments/<id>.json` (tokens and bot code included while it runs: stays local), and
 * picked up again after a restart.
 */
export const MAX_ENTRANTS = 8;

export interface TournamentGame {
  match: string;
  /** The entrant in the first seat, by index. */
  first: number;
  /** The winner's index, null for a draw, absent while it's being played. */
  winner?: number | null;
}

/** Two entrants, by index. In a knockout they're null until the round before is decided. */
export interface Pairing {
  round: number;
  a: number | null;
  b: number | null;
  games: TournamentGame[];
  /** Knockout: who goes through. */
  winner?: number;
  /** Knockout, first round: no opponent, so `a` goes straight through. */
  bye?: boolean;
}

interface Tournament {
  id: string;
  name: string;
  game: GameId;
  format: "round-robin" | "knockout";
  createdAt: string;
  finishedAt?: string;
  status: "in-progress" | "completed" | "stopped";
  /** Why it stopped, when a match couldn't start. */
  error?: string;
  turnTimeoutMs: number;
  chat: boolean;
  gamesPerPair: number;
  parallel: number;
  entrants: { name: string; kind: AgentSpec["kind"]; /** Gone once it's over. */ agent?: AgentSpec; token?: string; /** An external agent has asked for its first match. */ here?: boolean }[];
  pairings: Pairing[];
}

export interface TournamentRow {
  rank: number;
  name: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  /** A win is 1, a draw a half. */
  points: number;
  /** Round robin: Sonneborn-Berger, the points of everyone it beat plus half those of everyone it drew with. */
  tiebreak: number;
}

/** A tournament as anyone may see it: no tokens, no code. */
export type TournamentSummary = Omit<Tournament, "entrants"> & {
  /** `ready` is false until an external agent has asked for its first match. */
  entrants: { name: string; kind: AgentSpec["kind"]; ready: boolean }[];
  standings: TournamentRow[];
};

export interface CreateTournamentInput {
  name?: string;
  game?: GameId;
  format?: Tournament["format"];
  entrants: AgentSpec[];
  gamesPerPair?: number;
  parallel?: number;
  turnTimeoutMs?: number;
  chat?: boolean;
}

export type NextMatch =
  | { status: "play"; matchId: string; seat: string; opponent: string; round: number }
  | { status: "waiting"; /** Agents that haven't asked for a match yet. */ notHere: string[] }
  | { status: "done"; rank: number; of: number; final: boolean };

const g = globalThis as typeof globalThis & { __tournaments?: Map<string, Tournament> };
const tournaments: Map<string, Tournament> = (g.__tournaments ??= new Map());
const dir = () => join(process.env.ARENA_DATA_DIR || ".arena", "tournaments");

/** Everyone meets everyone once, by the circle method, with first moves shared out evenly. */
export function roundRobin(n: number): Pairing[] {
  const ring: (number | null)[] = Array.from({ length: n }, (_, i) => i);
  if (n % 2) ring.unshift(null); // sits a different entrant out each round
  const out: Pairing[] = [];
  for (let round = 1; round < ring.length; round++) {
    for (let i = 0; i < ring.length / 2; i++) {
      const pair = [ring[i], ring[ring.length - 1 - i]];
      if (i ? i % 2 : round % 2 === 0) pair.reverse();
      if (pair[0] !== null && pair[1] !== null) out.push({ round, a: pair[0], b: pair[1], games: [] });
    }
    ring.splice(1, 0, ring.pop()!);
  }
  return out;
}

/** A single-elimination bracket: seeds one and two can only meet in the final, and the top seeds get the byes. */
export function bracket(n: number): Pairing[] {
  let seeds = [0];
  while (seeds.length < n) seeds = seeds.flatMap((s) => [s, seeds.length * 2 - 1 - s]);
  const out: Pairing[] = [];
  for (let i = 0; i < seeds.length; i += 2) {
    const [a, b] = [seeds[i], seeds[i + 1]];
    out.push(b < n ? { round: 1, a, b, games: [] } : { round: 1, a, b: null, games: [], winner: a, bye: true });
  }
  for (let round = 2, size = seeds.length / 4; size >= 1; round++, size /= 2) {
    for (let i = 0; i < size; i++) out.push({ round, a: null, b: null, games: [] });
  }
  fillBracket(out);
  return out;
}

/** Moves every decided winner into its place in the next round. */
function fillBracket(pairings: Pairing[]) {
  for (let round = 1; ; round++) {
    const next = pairings.filter((p) => p.round === round + 1);
    if (!next.length) return;
    pairings.filter((p) => p.round === round).forEach((p, i) => {
      if (p.winner !== undefined) next[i >> 1][i % 2 ? "b" : "a"] = p.winner;
    });
  }
}

const playing = (p: Pairing) => p.games.find((game) => game.winner === undefined);
const has = (p: Pairing, i: number) => p.a === i || p.b === i;
const decided = (t: Tournament, p: Pairing) => (t.format === "knockout" ? p.winner !== undefined : p.games.length >= t.gamesPerPair && !playing(p));

/** Starts the matches that can start: both sides known, free and here, and no more than `parallel` at once. */
function advance(t: Tournament) {
  if (t.status !== "in-progress") return;
  try {
    for (const p of t.pairings) {
      const on = t.pairings.filter(playing);
      if (on.length >= t.parallel) break;
      const { a, b } = p;
      if (a === null || b === null || decided(t, p)) continue;
      if (on.some((o) => has(o, a) || has(o, b)) || !t.entrants[a].here || !t.entrants[b].here) continue;
      // The first name in the pairing moves first; a second game swaps the seats.
      const [first, second] = p.games.length % 2 ? [b, a] : [a, b];
      const seats = getGame(t.game).seats;
      const { match } = createMatch(
        { game: t.game, [seats[0]]: t.entrants[first].agent, [seats[1]]: t.entrants[second].agent, turnTimeoutMs: t.turnTimeoutMs, chat: t.chat } as CreateMatchInput,
        { id: t.id, tokens: { [seats[0]]: t.entrants[first].token, [seats[1]]: t.entrants[second].token } },
      );
      const game: TournamentGame = { match: match.id, first };
      p.games.push(game);
      void follow(t, p, game);
    }
  } catch (e) {
    end(t, "stopped");
    t.error = (e as Error).message;
    console.error(`[arena] tournament ${t.id} stopped:`, e);
  }
  if (t.status === "in-progress" && t.pairings.every((p) => decided(t, p))) end(t, "completed");
  save(t);
}

function end(t: Tournament, status: Tournament["status"]) {
  t.status = status;
  t.finishedAt = new Date().toISOString();
  for (const e of t.entrants) delete e.agent;
}

/** Waits for a match to end, records it and moves the tournament on. */
async function follow(t: Tournament, p: Pairing, game: TournamentGame) {
  const m = await whenOver(game.match);
  if (!m) {
    p.games.splice(p.games.indexOf(game), 1); // its file is gone or broken: play it again
    return advance(t);
  }
  const other = game.first === p.a ? p.b : p.a;
  const winner = m.result?.winner;
  game.winner = !winner ? null : winner === Object.keys(m.players)[0] ? game.first : other;
  if (t.format === "knockout") {
    // A draw is played again with the seats swapped; after a second one the better seed goes through.
    if (game.winner !== null) p.winner = game.winner;
    else if (p.games.length > 1) p.winner = Math.min(p.a!, p.b!);
    fillBracket(t.pairings);
  }
  if (t.status === "in-progress") advance(t);
  else save(t);
}

/** Write then rename, as with matches. */
function save(t: Tournament) {
  try {
    mkdirSync(dir(), { recursive: true });
    const file = join(dir(), `${t.id}.json`);
    writeFileSync(`${file}.tmp`, JSON.stringify(t, null, 2));
    renameSync(`${file}.tmp`, file);
  } catch (e) {
    console.error(`[arena] could not save tournament ${t.id}:`, e);
  }
}

let resumed = false;

/** Loads the saved tournaments and goes on with the ones a previous process left running. Runs once per process. */
export function resumeTournaments(): void {
  if (resumed) return;
  resumed = true;
  let files: string[] = [];
  try {
    files = readdirSync(dir()).filter((f) => f.endsWith(".json"));
  } catch {
    return; // none yet
  }
  for (const f of files) {
    try {
      const t = JSON.parse(readFileSync(join(dir(), f), "utf8")) as Tournament;
      if (tournaments.has(t.id)) continue; // a dev reload of this module; it's still running
      tournaments.set(t.id, t);
      for (const p of t.pairings) for (const game of p.games) if (game.winner === undefined) void follow(t, p, game);
      advance(t);
    } catch (e) {
      console.error(`[arena] could not load tournament ${f}:`, e);
    }
  }
}

function find(id: string): Tournament {
  resumeTournaments();
  const t = tournaments.get(id);
  if (!t) throw new ArenaError(404, "TOURNAMENT_NOT_FOUND", `No tournament ${id}`);
  return t;
}

/** Starts a tournament. Returns it plus a token for each external entrant, by name. */
/** Entrants keyed by name (or their place in the list), for `checkCodeBots`. */
export const byName = (entrants: { name?: string }[]): Record<string, unknown> =>
  Object.fromEntries(entrants.map((agent, i) => [agent.name ?? `Entrant ${i + 1}`, agent]));

export function createTournament(input: CreateTournamentInput): { tournament: TournamentSummary; tokens: Record<string, string> } {
  resumeTournaments();
  requireStorage();
  const game = getGame(input.game);
  const format = input.format ?? "round-robin";
  if (format === "knockout" && (input.gamesPerPair ?? 1) > 1) throw new ArenaError(400, "INVALID_REQUEST", "gamesPerPair is for a round robin; a knockout replays a draw by itself");
  const entrants = input.entrants.map((agent) => {
    const name = agentName(agent, game);
    if (agent.kind === "code" || agent.kind === "webhook") customSource(agent, name).close?.(); // refuse a bad one now, not rounds in
    return { name, kind: agent.kind, agent, ...(agent.kind === "external" ? { token: randomUUID() } : { here: true }) };
  });
  const names = entrants.map((e) => e.name);
  const twice = names.find((name, i) => names.indexOf(name) !== i);
  if (twice !== undefined) throw new ArenaError(400, "DUPLICATE_NAME", `Two entrants are called ${JSON.stringify(twice)}; give each its own name`);
  const t: Tournament = {
    id: `t-${randomBytes(4).toString("hex")}`,
    name: input.name || `${game.name} ${format === "knockout" ? "knockout" : "round robin"}`,
    game: game.id as GameId,
    format,
    createdAt: new Date().toISOString(),
    status: "in-progress",
    turnTimeoutMs: input.turnTimeoutMs ?? DEFAULT_TURN_TIMEOUT_MS,
    chat: input.chat ?? getSettings().chat,
    gamesPerPair: input.gamesPerPair ?? 1,
    parallel: input.parallel ?? 1,
    entrants,
    pairings: format === "knockout" ? bracket(entrants.length) : roundRobin(entrants.length),
  };
  tournaments.set(t.id, t);
  advance(t);
  return { tournament: summarize(t), tokens: Object.fromEntries(t.entrants.flatMap((e) => (e.token ? [[e.name, e.token]] : []))) };
}

/** Starts no more matches. The ones being played go on and still count. */
export function stopTournament(id: string): TournamentSummary {
  const t = find(id);
  if (t.status !== "in-progress") throw new ArenaError(409, "TOURNAMENT_OVER", "The tournament is over");
  end(t, "stopped");
  save(t);
  return summarize(t);
}

/**
 * Checks an external entrant in and waits up to `waitMs` for its next match. Its matches don't start before the
 * first call, so nobody loses on time while agents are still being connected.
 */
export async function nextMatch(id: string, token: string, waitMs = 25_000): Promise<NextMatch> {
  const t = find(id);
  const me = t.entrants.findIndex((e) => e.token && e.token === token);
  if (me < 0) throw new ArenaError(403, "BAD_TOURNAMENT_TOKEN", "That token doesn't belong to an entrant in this tournament");
  if (!t.entrants[me].here) {
    t.entrants[me].here = true;
    advance(t);
  }
  const deadline = Date.now() + Math.min(Math.max(waitMs, 0), 60_000);
  for (;;) {
    const on = t.pairings.find((p) => has(p, me) && playing(p));
    const m = on && getMatch(playing(on)!.match);
    // A match that has just ended is recorded in a moment; don't hand it out again.
    if (on && m?.status === "in-progress") {
      const [seat] = Object.entries(m.players).find(([, p]) => p.name === t.entrants[me].name)!;
      return { status: "play", matchId: m.id, seat, opponent: t.entrants[on.a === me ? on.b! : on.a!].name, round: on.round };
    }
    if (!on) {
      const mine = t.pairings.filter((p) => has(p, me));
      const out = t.format === "knockout" ? mine.some((p) => p.winner !== undefined && p.winner !== me) : mine.every((p) => decided(t, p));
      if (out || t.status !== "in-progress") {
        return { status: "done", rank: standings(t).find((r) => r.name === t.entrants[me].name)!.rank, of: t.entrants.length, final: t.status !== "in-progress" };
      }
    }
    const left = deadline - Date.now();
    if (left <= 0) return { status: "waiting", notHere: t.entrants.filter((e) => !e.here).map((e) => e.name) };
    await new Promise((r) => setTimeout(r, Math.min(left, 250)));
  }
}

/** Best first; equals share a rank. A knockout ranks by how far each got, a round robin by points, then the tiebreak. */
function standings(t: Tournament): TournamentRow[] {
  const rows = t.entrants.map((e) => ({ name: e.name, played: 0, won: 0, drawn: 0, lost: 0, points: 0, tiebreak: 0 }));
  const games = t.pairings.flatMap((p) => p.games.filter((x) => x.winner !== undefined).map((x) => ({ a: p.a!, b: p.b!, winner: x.winner! as number | null })));
  for (const { a, b, winner } of games) {
    for (const i of [a, b]) {
      rows[i].played++;
      rows[i][winner === null ? "drawn" : winner === i ? "won" : "lost"]++;
      rows[i].points += winner === null ? 0.5 : winner === i ? 1 : 0;
    }
  }
  for (const { a, b, winner } of games) {
    if (winner !== b) rows[a].tiebreak += rows[b].points * (winner === null ? 0.5 : 1);
    if (winner !== a) rows[b].tiebreak += rows[a].points * (winner === null ? 0.5 : 1);
  }
  const score = rows.map((r, i) => {
    if (t.format === "round-robin") return [r.points, r.tiebreak];
    const mine = t.pairings.filter((p) => has(p, i));
    return [mine.filter((p) => p.winner === i).length, mine.some((p) => p.winner !== undefined && p.winner !== i) ? 0 : 1];
  });
  const better = (i: number, j: number) => score[j][0] - score[i][0] || score[j][1] - score[i][1];
  return rows
    .map((r, i) => ({ rank: 1 + rows.filter((_, j) => better(j, i) < 0).length, ...r }))
    .sort((x, y) => x.rank - y.rank); // stable: equals stay in entry order
}

function summarize(t: Tournament): TournamentSummary {
  return { ...t, entrants: t.entrants.map((e) => ({ name: e.name, kind: e.kind, ready: !!e.here })), standings: standings(t) };
}

export const getTournament = (id: string): TournamentSummary => summarize(find(id));

/** Newest first. */
export function listTournaments(): TournamentSummary[] {
  resumeTournaments();
  return [...tournaments.values()].map(summarize).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
