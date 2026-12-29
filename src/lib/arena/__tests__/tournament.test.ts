/** @jest-environment node */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getMatch, resign, submitMove, waitForTurn } from "../arena";
import { createTournamentSchema } from "../schema";
import { bracket, createTournament, getTournament, nextMatch, roundRobin, stopTournament, type TournamentSummary } from "../tournament";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arena-tournament-"));
  process.env.ARENA_DATA_DIR = dir;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const agent = (name: string) => ({ kind: "external" as const, name });
const until = async (id: string, done: (t: TournamentSummary) => boolean) => {
  for (let i = 0; i < 400; i++) {
    const t = getTournament(id);
    if (done(t)) return t;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`still ${JSON.stringify(getTournament(id))}`);
};

/** Plays every match it's given: resigns against a name in `beats`, else waits for the other side to. */
async function play(id: string, token: string, losesTo: string[]) {
  for (;;) {
    const next = await nextMatch(id, token, 3000);
    if (next.status === "done") return next;
    if (next.status === "waiting") continue;
    if (losesTo.includes(next.opponent)) resign(next.matchId, token);
    else while ((await waitForTurn(next.matchId, token, 1000)).status !== "finished") await new Promise((r) => setTimeout(r, 5));
  }
}

it("pairs everyone once, one game a round each, with first moves shared out", () => {
  for (let n = 2; n <= 8; n++) {
    const all = roundRobin(n);
    expect(new Set(all.map((p) => [p.a, p.b].sort().join())).size).toBe((n * (n - 1)) / 2);
    expect(all).toHaveLength((n * (n - 1)) / 2);
    for (const round of new Set(all.map((p) => p.round))) {
      const names = all.filter((p) => p.round === round).flatMap((p) => [p.a, p.b]);
      expect(new Set(names).size).toBe(names.length);
    }
    const firsts = Array.from({ length: n }, (_, i) => all.filter((p) => p.a === i).length);
    expect(Math.max(...firsts) - Math.min(...firsts)).toBeLessThanOrEqual(1);
  }
});

it("draws a bracket with byes for the top seeds", () => {
  for (let n = 2; n <= 8; n++) expect(bracket(n).filter((p) => !p.bye)).toHaveLength(n - 1);
  expect(bracket(8).filter((p) => p.round === 1).map((p) => [p.a, p.b])).toEqual([[0, 7], [3, 4], [1, 6], [2, 5]]);
  const five = bracket(5);
  expect(five.filter((p) => p.bye).map((p) => p.a)).toEqual([0, 1, 2]);
  expect(five.find((p) => p.round === 2)).toMatchObject({ a: 0, b: null });
});

it("runs a round robin on one token per agent and waits for agents to turn up", async () => {
  const { tournament, tokens } = createTournament({ game: "tictactoe", entrants: [agent("A"), agent("B"), agent("C")] });
  expect(JSON.stringify(tournament)).not.toContain(tokens.A);
  expect(await nextMatch(tournament.id, tokens.A, 0)).toEqual({ status: "waiting", notHere: ["B", "C"] });
  expect(tournament.pairings.flatMap((p) => p.games)).toEqual([]);
  const [a, b, c] = await Promise.all([play(tournament.id, tokens.A, []), play(tournament.id, tokens.B, ["A"]), play(tournament.id, tokens.C, ["A", "B"])]);
  expect([a.rank, b.rank, c.rank]).toEqual([1, 2, 3]);
  const t = await until(tournament.id, (x) => x.status === "completed");
  expect(t.standings.map((r) => [r.rank, r.name, r.won, r.lost, r.points])).toEqual([[1, "A", 2, 0, 2], [2, "B", 1, 1, 1], [3, "C", 0, 2, 0]]);
  expect(getMatch(t.pairings[0].games[0].match)).toMatchObject({ tournament: t.id, status: "completed" });
  // Over: the file has dropped the agents.
  expect(JSON.parse(readFileSync(join(dir, "tournaments", `${t.id}.json`), "utf8")).entrants[0].agent).toBeUndefined();
}, 20_000);

it("runs a knockout: losers are done, and the winner plays on", async () => {
  const { tournament, tokens } = createTournament({ game: "connect4", format: "knockout", parallel: 2, entrants: ["A", "B", "C", "D"].map(agent) });
  const [a, b, c, d] = await Promise.all([
    play(tournament.id, tokens.A, []), play(tournament.id, tokens.B, ["A"]), play(tournament.id, tokens.C, ["B"]), play(tournament.id, tokens.D, ["A"]),
  ]);
  expect([a.rank, b.rank, c.rank, d.rank]).toEqual([1, 2, 3, 3]);
  expect(await until(tournament.id, (x) => x.status === "completed")).toMatchObject({ pairings: [{ winner: 0 }, { winner: 1 }, { a: 0, b: 1, winner: 0 }] });
}, 20_000);

it("replays a drawn knockout game with the seats swapped, then sends the better seed through", async () => {
  const engine = { kind: "house" as const, bot: "search-engine" as const };
  const { tournament, tokens } = createTournament({ game: "tictactoe", format: "knockout", entrants: [{ ...engine, name: "P1" }, { ...engine, name: "P2" }] });
  expect(tokens).toEqual({});
  const t = await until(tournament.id, (x) => x.status === "completed");
  expect(t.pairings[0]).toMatchObject({ winner: 0, games: [{ first: 0, winner: null }, { first: 1, winner: null }] });
}, 20_000);

it("plays each pairing twice when asked, one match at a time", async () => {
  const random = (name: string) => ({ kind: "house" as const, bot: "random-mover" as const, name });
  const { tournament } = createTournament({ game: "tictactoe", gamesPerPair: 2, entrants: [random("X"), random("Y"), random("Z")] });
  const t = await until(tournament.id, (x) => {
    expect(x.pairings.flatMap((p) => p.games).filter((game) => game.winner === undefined).length).toBeLessThanOrEqual(1);
    return x.status === "completed";
  });
  for (const p of t.pairings) expect(p.games.map((game) => game.first)).toEqual([p.a, p.b]);
  expect(t.standings.reduce((n, r) => n + r.points, 0)).toBe(6);
}, 20_000);

it("goes on after a restart", async () => {
  const { tournament, tokens } = createTournament({ game: "tictactoe", turnTimeoutMs: 5000, entrants: [agent("A"), agent("B"), agent("C")] });
  for (const token of Object.values(tokens)) await nextMatch(tournament.id, token, 0);
  const before = getTournament(tournament.id).pairings.flatMap((p) => p.games);
  expect(before).toHaveLength(1);
  // A new process: fresh modules and registries, same files.
  const registries = globalThis as unknown as Record<string, unknown>;
  const kept = [registries.__arena, registries.__tournaments];
  delete registries.__arena;
  delete registries.__tournaments;
  jest.resetModules();
  const fresh = (await import("../tournament")) as typeof import("../tournament");
  const arena = (await import("../arena")) as typeof import("../arena");
  const byName = Object.entries(tokens);
  const first = await Promise.all(byName.map(([, token]) => fresh.nextMatch(tournament.id, token, 0)));
  expect(first.filter((n) => n.status === "play").map((n) => n.status === "play" && n.matchId)).toEqual([before[0].match, before[0].match]);
  const loser = byName[first.findIndex((n) => n.status === "play")][1];
  arena.resign(before[0].match, loser);
  await new Promise((r) => setTimeout(r, 50));
  expect(fresh.getTournament(tournament.id).pairings.flatMap((p) => p.games)).toHaveLength(2);
  fresh.stopTournament(tournament.id);
  [registries.__arena, registries.__tournaments] = kept;
}, 20_000);

it("stops on request, letting the match on the board count", async () => {
  const { tournament, tokens } = createTournament({ game: "tictactoe", entrants: [agent("A"), agent("B"), agent("C")] });
  for (const token of Object.values(tokens)) await nextMatch(tournament.id, token, 0);
  const [game] = getTournament(tournament.id).pairings.flatMap((p) => p.games);
  expect(stopTournament(tournament.id).status).toBe("stopped");
  expect(() => stopTournament(tournament.id)).toThrow("over");
  const { players } = getMatch(game.match)!;
  const [x, o] = Object.values(players).map((p) => tokens[p.name]);
  expect((await waitForTurn(game.match, x, 1000)).status).toBe("your-turn");
  submitMove(game.match, x, "b2");
  resign(game.match, o);
  await until(tournament.id, (t) => t.pairings.flatMap((p) => p.games)[0].winner !== undefined);
  expect(getTournament(tournament.id).pairings.flatMap((p) => p.games)).toHaveLength(1);
  expect(await nextMatch(tournament.id, x, 0)).toMatchObject({ status: "done", rank: 1, final: true });
});

it("refuses shared names, broken code, a stranger's token and an unknown tournament", async () => {
  expect(() => createTournament({ entrants: [agent("A"), agent("A")] })).toThrow(/Two entrants/);
  expect(() => createTournament({ entrants: [agent("A"), { kind: "code", name: "C", code: "export default (" }] })).toThrow(/C code bot/);
  expect(() => createTournament({ format: "knockout", gamesPerPair: 2, entrants: [agent("A"), agent("B")] })).toThrow(/round robin/);
  const { tournament } = createTournament({ entrants: [agent("A"), agent("B")] });
  await expect(nextMatch(tournament.id, "nope", 0)).rejects.toMatchObject({ code: "BAD_TOURNAMENT_TOKEN", status: 403 });
  await expect(nextMatch("t-0", "nope", 0)).rejects.toMatchObject({ code: "TOURNAMENT_NOT_FOUND", status: 404 });
});

it("keeps the match guards: no code bots or private webhooks on a shared arena, and a bounded clock", () => {
  const rival = agent("A");
  process.env.ARENA_ALLOWED_HOSTS = "arena.example";
  try {
    expect(() => createTournament({ entrants: [rival, { kind: "code", name: "C", code: "export default (s) => s.legalMoves[0]" }] })).toThrow(expect.objectContaining({ code: "CODE_BOTS_LOCAL_ONLY" }));
    expect(() => createTournament({ entrants: [rival, { kind: "webhook", name: "W", url: "http://127.0.0.1:1/x" }] })).toThrow(expect.objectContaining({ code: "WEBHOOK_PRIVATE_ADDRESS" }));
  } finally {
    delete process.env.ARENA_ALLOWED_HOSTS;
  }
  expect(createTournamentSchema.safeParse({ entrants: [rival, agent("B")], turnTimeoutMs: 3_600_001 }).success).toBe(false);
});
