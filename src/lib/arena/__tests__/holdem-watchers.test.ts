/**
 * @jest-environment node
 *
 * Watching a live Hold'em match: nobody's hole cards and no deck seed until the game ends. A hand that reached
 * showdown shows its cards, as at a table, and the finished match shows everything.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { replayPositions } from "../../replay";
import { createHoldemState } from "../../protocols/holdem";
import { createMatch, getMatch, listMatches, resign, spectatorBoard, submitMove, waitForTurn } from "../arena";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arena-watch-"));
  process.env.ARENA_DATA_DIR = dir;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const START = "seed=42;hands=3";
const dealt = createHoldemState(START).hole; // what the two seats really hold in hand 1
const hand1 = [...dealt.p1, ...dealt.p2];

const open: [string, string][] = [];
afterEach(() => {
  // End what a test left running, so no turn clock outlives the file.
  for (const [id, token] of open.splice(0)) if (getMatch(id)?.status === "in-progress") resign(id, token);
});

function start() {
  const { match, tokens } = createMatch({ game: "holdem", p1: { kind: "external", name: "One" }, p2: { kind: "external", name: "Two" }, startPosition: START });
  open.push([match.id, tokens.p1]);
  return { id: match.id, created: match, tokens };
}

/** Whoever is on the clock checks, or calls when it can't; returns once the arena has played the move. */
async function act(id: string, tokens: Record<string, string>) {
  const plies = getMatch(id)!.moves.length;
  for (let i = 0; i < 200; i++) {
    for (const token of Object.values(tokens)) {
      const view = await waitForTurn(id, token, 10);
      if (view.status !== "your-turn") continue;
      submitMove(id, token, view.legalMoves.includes("check") ? "check" : "call");
      while (getMatch(id)!.moves.length === plies) await new Promise((r) => setTimeout(r, 5));
      return;
    }
  }
  throw new Error("nobody came on the clock");
}

it("shows a watcher no hole cards and no seed while the game is live", async () => {
  const { id, created, tokens } = start();
  await act(id, tokens); // p1 calls
  await act(id, tokens); // p2 checks: the flop is dealt
  const live = getMatch(id)!;

  for (const text of [JSON.stringify(live), JSON.stringify(created), JSON.stringify(listMatches()), spectatorBoard(id)!]) {
    for (const card of hand1) expect(text).not.toContain(`"${card}"`);
    expect(text).not.toMatch(/"?seed"?\s*[:=]/);
  }
  const position = JSON.parse(live.position);
  expect(position.hole).toEqual({ p1: ["??", "??"], p2: ["??", "??"] });
  expect(position.board).toHaveLength(3); // the table's cards are for everyone
  expect(spectatorBoard(id)).toContain("p1 (BTN/SB): [?? ??]");
  expect(JSON.parse(live.startPosition).hole).toEqual({ p1: ["??", "??"], p2: ["??", "??"] });
});

it("gives the watch page every step already masked, and only for the one match", async () => {
  const { id, tokens } = start();
  await act(id, tokens);
  await act(id, tokens);
  const live = getMatch(id)!;
  expect(live.positions).toHaveLength(live.moves.length + 1);
  expect(live.positions!.at(-1)).toBe(live.position);
  expect(live.positions![0]).toBe(live.startPosition);
  expect(replayPositions(live)).toBe(live.positions); // the page draws these instead of replaying from a seed it doesn't have
  expect(listMatches().find((m) => m.id === id)!.positions).toBeUndefined();
});

it("still shows each seat its own cards, and only those", async () => {
  const { id, tokens } = start();
  const view = await waitForTurn(id, tokens.p1, 2000);
  expect(JSON.parse(view.position).hole).toEqual({ p1: dealt.p1, p2: ["??", "??"] });
});

it("shows a hand's cards once it reaches showdown, and hides the next hand's", async () => {
  const { id, tokens } = start();
  while (JSON.parse(getMatch(id)!.position).hand === 1) await act(id, tokens); // checked down to the river
  const next = JSON.parse(getMatch(id)!.position);
  expect(next.lastHand.showdown).toMatchObject({ p1: { cards: dealt.p1 }, p2: { cards: dealt.p2 } });
  expect(next.hole).toEqual({ p1: ["??", "??"], p2: ["??", "??"] });
});

it("shows everything once the game ends: both hands at every step, and the seed", async () => {
  const { id, tokens } = start();
  await act(id, tokens);
  resign(id, tokens.p1);
  const done = getMatch(id)!;
  expect(done.status).not.toBe("in-progress");
  expect(done.positions).toBeUndefined();
  expect(JSON.parse(done.startPosition)).toMatchObject({ seed: 42, hole: dealt });
  expect(JSON.parse(replayPositions(done)[1]).hole).toEqual(dealt);
  expect(spectatorBoard(id) ?? "").not.toContain("??");
});
