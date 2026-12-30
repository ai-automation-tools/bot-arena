/**
 * @jest-environment node
 *
 * Files in the saved-matches folder that aren't saved matches: they are skipped, with one log line each, and the
 * real matches beside them still list and open.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMatch, getMatch, listMatches, resign } from "../arena";
import { leaderboard } from "../leaderboard";

let dir: string;
let logged: jest.SpyInstance;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arena-saved-"));
  process.env.ARENA_DATA_DIR = dir;
  logged = jest.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => {
  logged.mockRestore();
  rmSync(dir, { recursive: true, force: true });
});

const BAD: Record<string, string> = {
  "not-json": "{ this is not json",
  "wrong-shape": JSON.stringify({ id: "wrong-shape", hello: 1 }),
  "null": "null",
  "a-list": "[1, 2, 3]",
  "a-string": '"hello"',
  "unknown-game": JSON.stringify({ id: "unknown-game", game: "snakes", createdAt: "2026-01-01T00:00:00.000Z", status: "completed", players: { a: { name: "A", kind: "external" }, b: { name: "B", kind: "external" } }, position: "", startPosition: "", moves: [], result: null, toMove: "a", turnTimeoutMs: 1000 }),
  "no-players": JSON.stringify({ id: "no-players", game: "chess", createdAt: "2026-01-01T00:00:00.000Z", status: "completed", position: "", moves: [], result: null }),
  "moves-not-a-list": JSON.stringify({ id: "moves-not-a-list", game: "tictactoe", createdAt: "2026-01-01T00:00:00.000Z", status: "completed", players: { x: { name: "A" }, o: { name: "B" } }, position: ".........", moves: "e4", result: null }),
};

it("skips files that aren't saved matches and keeps the real ones", () => {
  const { match, tokens } = createMatch({ game: "tictactoe", x: { kind: "external", name: "Real X" }, o: { kind: "external", name: "Real O" } });
  resign(match.id, tokens.x); // finished, so it's saved beside the bad files
  mkdirSync(join(dir, "matches"), { recursive: true });
  for (const [name, text] of Object.entries(BAD)) writeFileSync(join(dir, "matches", `${name}.json`), text);

  const list = listMatches();
  expect(list.map((m) => m.id)).toEqual([match.id]);
  for (const name of Object.keys(BAD)) expect(getMatch(name)).toBeNull();
  expect(getMatch(match.id)?.result?.winner).toBe("o");
  // what the Matches and Leaderboard pages do with the list
  expect(() => leaderboard(list)).not.toThrow();
});

it("says so once per file, not on every list", () => {
  listMatches();
  listMatches();
  const lines = logged.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("skipping"));
  expect(lines).toHaveLength(Object.keys(BAD).length);
  expect(lines.some((l) => l.includes("wrong-shape.json") && l.includes("not a saved match"))).toBe(true);
});

it("still reads a chess game saved before 0.3 (white, black, fen, startFen)", () => {
  const old = { id: "old-chess", createdAt: "2025-01-01T00:00:00.000Z", status: "completed", white: { name: "W", kind: "house" }, black: { name: "B", kind: "house" }, turnTimeoutMs: 1000, toMove: "white", fen: "8/8/8/8/8/8/8/K6k w - - 0 1", startFen: "8/8/8/8/8/8/8/K6k w - - 0 1", moves: [], result: { outcome: "draw", winner: null, reason: "insufficient material" } };
  writeFileSync(join(dir, "matches", "old-chess.json"), JSON.stringify(old));
  expect(getMatch("old-chess")).toMatchObject({ game: "chess", players: { white: { name: "W" }, black: { name: "B" } }, position: old.fen });
  expect(listMatches().map((m) => m.id)).toContain("old-chess");
});
