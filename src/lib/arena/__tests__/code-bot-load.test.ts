/**
 * @jest-environment node
 *
 * A code bot is loaded in a worker thread before its match exists, so top-level code that never returns is
 * refused without stopping the server's own thread while the limit runs down.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkCodeBot, compileCodeBot } from "../agents";
import { ArenaError, checkCodeBots, createMatch } from "../arena";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arena-load-"));
  process.env.ARENA_DATA_DIR = dir;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => {
  delete process.env.ARENA_ALLOWED_HOSTS;
});

const GOOD = "export default (s) => s.legalMoves[0]";

it("refuses top-level code that never returns, and this thread keeps running meanwhile", async () => {
  let ticks = 0;
  const timer = setInterval(() => ticks++, 20);
  const refused = await checkCodeBot("while (true) {}", 600).catch((e: Error) => e.message);
  clearInterval(timer);
  expect(refused).toMatch(/still running after 0\.6 seconds/);
  expect(ticks).toBeGreaterThan(5); // on this thread the same loop allowed none
});

it("refuses code that doesn't parse, throws while loading, or defines no bot", async () => {
  await expect(checkCodeBot("export default (s) => {")).rejects.toThrow(/Unexpected|expected/i);
  await expect(checkCodeBot("throw new Error('boom at load')")).rejects.toThrow("boom at load");
  await expect(checkCodeBot("const x = 1")).rejects.toThrow(/must `export default function/);
});

it("accepts both documented shapes, and a bot that leaves a timer running at load", async () => {
  await expect(checkCodeBot(GOOD)).resolves.toBeUndefined();
  await expect(checkCodeBot("function bot(s) { return s.legalMoves[0] }")).resolves.toBeUndefined();
  await expect(checkCodeBot("setTimeout(() => {}, 60000); export default (s) => s.legalMoves[0]")).resolves.toBeUndefined();
});

it("doesn't run checked code a second time on this thread", async () => {
  // Loading it takes 300 ms of busy work. Checked first, compiling it is then immediate.
  const slow = "const until = performance.now() + 300; while (performance.now() < until) {} export default (s) => s.legalMoves[0]";
  await checkCodeBot(slow);
  const started = performance.now();
  compileCodeBot(slow).close?.();
  expect(performance.now() - started).toBeLessThan(150);
});

it("names the seat and answers BAD_BOT_CODE for a match, and passes a good one on", async () => {
  const bad = await checkCodeBots({ game: "tictactoe", x: { kind: "code", code: "nope(" }, o: { kind: "house", bot: "random-mover" } }).catch((e) => e);
  expect(bad).toBeInstanceOf(ArenaError);
  expect(bad).toMatchObject({ status: 400, code: "BAD_BOT_CODE" });
  expect(bad.message).toMatch(/^x code bot: /);

  const seats = { x: { kind: "code", code: GOOD }, o: { kind: "external" } } as const;
  await expect(checkCodeBots(seats)).resolves.toBeUndefined();
  expect(createMatch({ game: "tictactoe", ...seats }).match.status).toBe("in-progress");
});

it("runs nothing on an arena served to other machines: the match is refused instead", async () => {
  process.env.ARENA_ALLOWED_HOSTS = "arena.example";
  const seats = { x: { kind: "code", code: "while (true) {}" }, o: { kind: "external" } } as const;
  const started = performance.now();
  await expect(checkCodeBots(seats)).resolves.toBeUndefined();
  expect(performance.now() - started).toBeLessThan(500);
  expect(() => createMatch({ game: "tictactoe", ...seats })).toThrow(expect.objectContaining({ code: "CODE_BOTS_LOCAL_ONLY" }));
});
