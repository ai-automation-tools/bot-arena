/**
 * @jest-environment node
 *
 * Liar's Dice: bidding order, wild ones, challenges both ways, the end of a match, seeded replay, the per-seat
 * hidden-information view, zero-cheat bots, and the arena with code, house and external seats.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seededRng } from "../../house-bots";
import {
  LIARSDICE_HOUSE_BOTS, applyLiarsDiceMove, chanceAtLeast, createLiarsDiceState, liarsDiceBoardText, liarsDiceExtraView,
  liarsDiceLegalMoves, liarsDicePosition, liarsDiceProtocol, parseLiarsDiceMove, type LiarsDiceState,
} from "../../protocols/liarsdice";
import { createMatch, getMatch, resign, submitMove, waitForTurn } from "../arena";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arena-liarsdice-"));
  process.env.ARENA_DATA_DIR = dir;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function finished(id: string) {
  for (let i = 0; i < 1000; i++) {
    const m = getMatch(id);
    if (m && m.status !== "in-progress") return m;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`match ${id} never finished`);
}

/** A round with chosen dice. */
const withDice = (p1: number[], p2: number[]): LiarsDiceState => ({ ...createLiarsDiceState("1"), dice: { p1, p2 } });
const play = (s: LiarsDiceState, ...moves: string[]) => moves.reduce(applyLiarsDiceMove, s);

describe("bidding", () => {
  it("opens with any bid but no challenge", () => {
    const s = createLiarsDiceState("42");
    expect(s).toMatchObject({ round: 1, currentPlayer: "p1", bids: [] });
    expect([s.dice.p1.length, s.dice.p2.length]).toEqual([5, 5]);
    const legal = liarsDiceLegalMoves(s);
    expect(legal).toHaveLength(60); // 10 dice x 6 faces
    expect(legal).not.toContain("liar");
  });

  it("raises by more dice of any face or the same number of a higher face, never past the dice in play", () => {
    const s = play(createLiarsDiceState("42"), "3x4");
    expect(s.currentPlayer).toBe("p2");
    const legal = liarsDiceLegalMoves(s);
    expect(legal).toEqual(expect.arrayContaining(["3x5", "3x6", "4x1", "10x6", "liar"]));
    for (const no of ["3x4", "3x3", "2x6", "11x1"]) expect(legal).not.toContain(no);
    expect(liarsDiceLegalMoves(play(s, "10x6"))).toEqual(["liar"]);
  });

  it("reads the ways an agent writes a bid or a challenge, and rejects the rest", () => {
    const s = play(createLiarsDiceState("42"), "1x2");
    for (const input of ["3x5", " 3 X 5 ", "bid 3x5", "3 5s", "3×5", "3*5"]) expect(parseLiarsDiceMove(s, input)).toMatchObject({ san: "3x5" });
    for (const input of ["liar", "LIAR", "challenge", "call liar"]) expect(parseLiarsDiceMove(s, input)).toMatchObject({ san: "liar" });
    for (const input of ["1x2", "35", "3x7", "0x3", "", null, { from: "a", to: "b" }]) expect(parseLiarsDiceMove(s, input)).toHaveProperty("error");
    expect(parseLiarsDiceMove(createLiarsDiceState("42"), "liar")).toHaveProperty("error");
  });
});

describe("challenges", () => {
  it("costs the challenger a die when the bid holds, counting ones as wild", () => {
    const s = play(withDice([1, 2, 3, 5, 5], [1, 2, 3, 4, 5]), "5x5", "liar"); // three fives and two ones
    expect(s.lastRound).toMatchObject({ round: 1, actual: 5, challenger: "p2", loser: "p2" });
    expect([s.dice.p1.length, s.dice.p2.length]).toEqual([5, 4]);
    expect(s).toMatchObject({ round: 2, currentPlayer: "p2", bids: [], finished: false });
  });

  it("costs the bidder a die when it doesn't", () => {
    const s = play(withDice([1, 2, 3, 5, 5], [1, 2, 3, 4, 5]), "6x5", "liar");
    expect(s.lastRound).toMatchObject({ actual: 5, loser: "p1" });
    expect(s).toMatchObject({ round: 2, currentPlayer: "p1" });
    expect(s.dice.p1).toHaveLength(4);
  });

  it("counts only ones for a bid on ones", () => {
    expect(play(withDice([1, 6, 6, 6, 6], [1, 6, 6, 6, 6]), "3x1", "liar").lastRound).toMatchObject({ actual: 2, loser: "p1" });
  });

  it("ends the match when a seat loses its last die", () => {
    const s = play(withDice([2], [3, 4, 6]), "2x2", "liar");
    expect(s).toMatchObject({ finished: true, dice: { p1: [], p2: [3, 4, 6] } });
    expect(liarsDiceLegalMoves(s)).toEqual([]);
    expect(liarsDiceProtocol.checkCompletion(s, [])).toMatchObject({
      complete: true,
      result: { outcome: "win", winnerId: "p2", loserId: "p1", reason: "last dice standing, 3 left" },
    });
    expect(liarsDiceProtocol.validateMove(s, { notation: "1x2" }, "p1")).toMatchObject({ violations: ["GAME_OVER"] });
  });

  it("refuses the wrong player", () => {
    expect(liarsDiceProtocol.validateMove(createLiarsDiceState("1"), { notation: "1x2" }, "p2")).toMatchObject({ violations: ["WRONG_PLAYER"] });
  });
});

describe("seeds", () => {
  it("rolls the same match from a seed or its saved start position, and other dice from another seed", () => {
    const a = createLiarsDiceState("seed=99");
    const b = createLiarsDiceState(liarsDicePosition(a));
    const moves = ["2x3", "liar", "1x4", "liar"];
    expect(liarsDicePosition(play(b, ...moves))).toBe(liarsDicePosition(play(a, ...moves)));
    const rolls = new Set(Array.from({ length: 20 }, (_, i) => JSON.stringify(createLiarsDiceState(String(i + 1)).dice)));
    expect(rolls.size).toBe(20);
  });

  it("refuses a bad start position", () => {
    for (const bad of ["dice", "0", "seed=0", "4294967296", "{}", "{oops"]) expect(() => createLiarsDiceState(bad)).toThrow(/Bad Liar's Dice/);
  });
});

describe("hidden information", () => {
  it("never puts the other seat's dice or the seed in a seat's view", () => {
    const s = play(withDice([2, 2, 2, 2, 2], [6, 6, 6, 6, 6]), "1x3");
    const p1 = JSON.parse(liarsDicePosition(s, "p1"));
    expect(p1).toMatchObject({ dice: { p1: [2, 2, 2, 2, 2], p2: ["?", "?", "?", "?", "?"] } });
    expect(p1).not.toHaveProperty("seed");
    expect(liarsDiceBoardText(s, "p1")).toContain("p2: [? ? ? ? ?]");
    expect(liarsDiceExtraView(s, "p1")).toMatchObject({ yourDice: [2, 2, 2, 2, 2], diceCount: { p1: 5, p2: 5 }, currentBid: { by: "p1", count: 1, face: 3 } });
    expect(liarsDiceExtraView(s, "p1")).not.toHaveProperty("dice");
    expect(JSON.parse(liarsDicePosition(s))).toMatchObject({ seed: 1, dice: s.dice });
  });

  it("gives house bots nothing they could cheat with", () => {
    const base = play(createLiarsDiceState("77"), "2x3");
    const alt: LiarsDiceState = { ...base, seed: 5, dice: { p1: [6, 6, 6, 6, 6], p2: base.dice.p2 } };
    for (const bot of Object.values(LIARSDICE_HOUSE_BOTS)) expect(bot.create(seededRng(9))(alt)).toEqual(bot.create(seededRng(9))(base));
  });
});

describe("house bots", () => {
  it("works out the odds of unseen dice", () => {
    expect(chanceAtLeast(0, 5, 4)).toBe(1);
    expect(chanceAtLeast(1, 1, 4)).toBeCloseTo(1 / 3);
    expect(chanceAtLeast(1, 2, 1)).toBeCloseTo(11 / 36);
    expect(chanceAtLeast(3, 2, 4)).toBeCloseTo(0);
  });

  it.each([
    ["search-engine", "random-mover", 19],
    ["strong-engine", "search-engine", 15],
  ] as const)("%s beats %s in most of 20 seeded matches", (strong, weak, atLeast) => {
    let wins = 0;
    for (let g = 0; g < 20; g++) {
      const rng = seededRng(g + 1);
      const seat = g % 2 ? "p2" : "p1";
      const [a, b] = [LIARSDICE_HOUSE_BOTS[strong].create(rng), LIARSDICE_HOUSE_BOTS[weak].create(rng)];
      let s = createLiarsDiceState(String(g + 1));
      while (!s.finished) s = applyLiarsDiceMove(s, (s.currentPlayer === seat ? a : b)(s).notation);
      if (s.dice[seat].length) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(atLeast);
  });
});

describe("arena", () => {
  it("plays a code bot against Odds Caller to the last die", async () => {
    const { match } = createMatch({
      game: "liarsdice",
      p1: { kind: "code", name: "Caller", code: 'export default (s) => s.currentBid ? "liar" : "1x" + s.yourDice[0]' },
      p2: { kind: "house", bot: "search-engine" },
      startPosition: "seed=5",
      turnTimeoutMs: 5000,
    });
    expect(match.players).toMatchObject({ p1: { name: "Caller" }, p2: { name: "Odds Caller" } });
    expect(await finished(match.id)).toMatchObject({ status: "completed", result: { reason: expect.stringMatching(/^last dice standing, \d left$/) } });
  }, 30_000);

  it("hides the dice between two external agents and shows them once the game is over", async () => {
    const { match, tokens } = createMatch({ game: "liarsdice", p1: { kind: "external" }, p2: { kind: "external" }, startPosition: "19" });
    const p1 = JSON.parse((await waitForTurn(match.id, tokens.p1, 2000)).position);
    expect(p1.dice.p2).toEqual(["?", "?", "?", "?", "?"]);
    expect(submitMove(match.id, tokens.p1, "2 4s")).toEqual({ san: "2x4" });
    const view = await waitForTurn(match.id, tokens.p2, 2000);
    expect(view).toMatchObject({ status: "your-turn", lastMove: "2x4", currentBid: { by: "p1", count: 2, face: 4 } });
    expect(JSON.stringify(view)).not.toContain('"seed"');
    expect(JSON.parse(view.position).dice.p1).toEqual(["?", "?", "?", "?", "?"]);
    const end = JSON.parse(resign(match.id, tokens.p2).position);
    expect(end).toMatchObject({ seed: 19, dice: { p1: p1.dice.p1 } });
  });

  it("asks for p1 and p2 seats", () => {
    expect(() => createMatch({ game: "liarsdice", white: { kind: "external" }, black: { kind: "external" } })).toThrow(/p1 and p2/);
  });
});
