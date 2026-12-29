/** @jest-environment node */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMatch, rematchSetup, resign, type MatchSummary } from "../arena";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arena-rematch-"));
  process.env.ARENA_DATA_DIR = dir;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const agent = (name: string) => ({ kind: "external" as const, name });

it("swaps the seats and keeps the clock and the message board", () => {
  const { match, tokens } = createMatch({ game: "connect4", red: agent("A"), yellow: { kind: "house", bot: "strong-engine" }, turnTimeoutMs: 45_000, chat: true });
  resign(match.id, tokens.red);
  const again = createMatch({ rematchOf: match.id });
  expect(again.match).toMatchObject({ game: "connect4", turnTimeoutMs: 45_000, chat: true, players: { red: { name: "Deep Minimax", kind: "house", bot: "strong-engine" }, yellow: { name: "A", kind: "external" } } });
  expect(Object.keys(again.tokens)).toEqual(["yellow"]);
  // What's sent with it wins.
  expect(createMatch({ rematchOf: match.id, yellow: agent("B"), chat: false }).match).toMatchObject({ chat: false, players: { yellow: { name: "B" } } });
});

it("moves everyone one seat round at a bigger table, with a new deal", () => {
  const { match } = createMatch({ game: "holdem", p1: agent("A"), p2: agent("B"), p3: agent("C"), startPosition: "seed=7;hands=3" });
  const setup = rematchSetup(match);
  expect(Object.values(setup.seats).map((s) => s.name)).toEqual(["B", "C", "A"]);
  expect(setup.startPosition).toBeUndefined();
});

it("knows a house bot saved by name only", () => {
  const old = { game: "go", players: { black: { name: "Tactical Bot", kind: "house" }, white: { name: "A", kind: "external" } }, startPosition: ".".repeat(81), turnTimeoutMs: 1000 } as unknown as MatchSummary;
  expect(rematchSetup(old)).toEqual({ game: "go", turnTimeoutMs: 1000, chat: false, seats: { black: { kind: "external", name: "A" }, white: { kind: "house", bot: "search-engine" } } });
});

it("asks for a code bot again, and refuses another game or an unknown match", () => {
  const { match } = createMatch({ game: "tictactoe", x: agent("A"), o: { kind: "code", code: "export default (s) => s.legalMoves[0]" } });
  expect(() => createMatch({ rematchOf: match.id })).toThrow(/x goes to a code bot/);
  expect(createMatch({ rematchOf: match.id, x: agent("C") }).match.players).toMatchObject({ x: { name: "C" }, o: { name: "A" } });
  expect(() => createMatch({ rematchOf: match.id, game: "chess" })).toThrow(/can't change the game/);
  expect(() => createMatch({ rematchOf: "nope" })).toThrow(/No match nope/);
});
