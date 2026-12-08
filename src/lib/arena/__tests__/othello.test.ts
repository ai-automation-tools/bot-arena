/**
 * @jest-environment node
 *
 * Othello: every way a game ends, passing, the move notation, start positions, the house bots, and the arena
 * running it for house, code and external seats.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seededRng } from "../../house-bots";
import {
  OTHELLO_HOUSE_BOTS, OTHELLO_START, applyOthelloMove, createOthelloState, othelloBoardText, othelloLegalMoves, othelloOver, othelloProtocol, parseOthelloMove,
  type OthelloState,
} from "../../protocols/othello";
import { ArenaError, createMatch, getMatch, submitMove, waitForTurn } from "../arena";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arena-othello-"));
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

/** A board from a map of squares to discs; the rest empty. */
function board(discs: Record<string, "B" | "W">): string {
  const cells = [...".".repeat(64)];
  for (const [sq, d] of Object.entries(discs)) cells[(Number(sq[1]) - 1) * 8 + "abcdefgh".indexOf(sq[0])] = d;
  return cells.join("");
}
const play = (...moves: string[]) => moves.reduce((s: OthelloState, m) => applyOthelloMove(s, m), createOthelloState());
const done = (s: OthelloState) => othelloProtocol.checkCompletion(s, []);
// Black has only b1 and a1 is white's, so black can't flank anything; white can play c1.
const BLACK_STUCK = board({ a1: "W", b1: "B", d4: "W", e4: "W", d5: "W", e5: "W" });

describe("rules", () => {
  it("starts with the four centre discs, black to move on d3, c4, f5 or e6", () => {
    const s = createOthelloState();
    expect(s.board).toBe(OTHELLO_START);
    expect(s.currentPlayer).toBe("black");
    expect(othelloLegalMoves(s)).toEqual(["d3", "c4", "f5", "e6"]);
  });

  it("flips every outflanked line and alternates black, white", () => {
    const s = play("d3");
    expect(s.board).toBe(board({ d3: "B", d4: "B", e4: "B", d5: "B", e5: "W" }));
    expect(s.currentPlayer).toBe("white");
    // White c5 flips d5 (against e5) and nothing on the diagonal through d4, which ends on an empty e3.
    const t = applyOthelloMove(s, "c5");
    expect(t.board).toBe(board({ d3: "B", d4: "B", e4: "B", c5: "W", d5: "W", e5: "W" }));
  });

  it("flips in every direction a move outflanks at once", () => {
    const s = createOthelloState(board({ c4: "W", d4: "W", e4: "W", e5: "W", b5: "B", d5: "B", f5: "B" }));
    expect(applyOthelloMove(s, "d3").board).toBe(board({ d3: "B", c4: "B", d4: "B", e4: "B", e5: "W", b5: "B", d5: "B", f5: "B" }));
  });

  it("passes only when no square flips a disc", () => {
    const s = createOthelloState(BLACK_STUCK);
    expect(othelloLegalMoves(s)).toEqual(["pass"]);
    expect(parseOthelloMove(s, "c1")).toMatchObject({ error: expect.stringContaining('send "pass"') });
    expect(parseOthelloMove(s, " PASS ")).toEqual({ move: { square: "pass" }, san: "pass" });
    const after = applyOthelloMove(s, "pass");
    expect(after).toMatchObject({ board: BLACK_STUCK, currentPlayer: "white", moveHistory: ["pass"] });
    expect(othelloLegalMoves(after)).toContain("c1");
    expect(parseOthelloMove(createOthelloState(), "pass")).toHaveProperty("error"); // black has moves here
  });

  it("ends when neither side can move with squares still empty, and counts the discs", () => {
    const s = applyOthelloMove(applyOthelloMove(createOthelloState(BLACK_STUCK), "pass"), "c1"); // white wipes black out
    expect(s.board.includes(".")).toBe(true);
    expect(othelloOver(s.board)).toBe(true);
    expect(othelloLegalMoves(s)).toEqual([]);
    expect(done(s)).toMatchObject({ complete: true, result: { outcome: "win", winnerId: "white", loserId: "black", reason: "disc count, 7 to 0" } });
  });

  it("ends on a full board: more discs wins, equal discs draw", () => {
    expect(done(createOthelloState("B".repeat(40) + "W".repeat(24)))).toMatchObject({ complete: true, result: { outcome: "win", winnerId: "black", reason: "disc count, 40 to 24" } });
    expect(done(createOthelloState("B".repeat(32) + "W".repeat(32)))).toMatchObject({ complete: true, result: { outcome: "draw", reason: "equal disc count, 32 each" } });
    expect(done(createOthelloState())).toEqual({ complete: false });
  });

  it("reads a square in either case and refuses an unreadable or non-flipping one, the wrong seat, or a move after the end", () => {
    const s = createOthelloState();
    expect(parseOthelloMove(s, " D3 ")).toEqual({ move: { square: "d3" }, san: "d3" });
    for (const bad of ["a1", "d4", "z9", "d", "", 19]) expect(parseOthelloMove(s, bad)).toMatchObject({ error: expect.stringMatching(/Legal moves: d3, c4, f5, e6$/) });
    expect(othelloProtocol.validateMove(s, { square: "d3" }, "white")).toMatchObject({ legal: false, violations: ["WRONG_PLAYER"] });
    expect(othelloProtocol.validateMove(s, { square: "d3" }, "black")).toMatchObject({ legal: true });
    const over = createOthelloState("B".repeat(64));
    expect(othelloProtocol.validateMove(over, { square: "pass" }, "black")).toMatchObject({ legal: false, violations: ["GAME_OVER"] });
  });

  it("draws a text board with columns a-h on top and rows 1-8 down the side", () => {
    expect(othelloBoardText(OTHELLO_START).split("\n")).toEqual([
      "  a b c d e f g h", "1 . . . . . . . .", "2 . . . . . . . .", "3 . . . . . . . .", "4 . . . W B . . .",
      "5 . . . B W . . .", "6 . . . . . . . .", "7 . . . . . . . .", "8 . . . . . . . .",
    ]);
  });

  it("accepts a start position and refuses bad ones", () => {
    expect(createOthelloState(BLACK_STUCK)).toMatchObject({ board: BLACK_STUCK, currentPlayer: "black" });
    expect(() => createOthelloState("..")).toThrow(/64 cells/);
    expect(() => createOthelloState(OTHELLO_START.replace("W", "X"))).toThrow(/64 cells/);
    expect(() => createOthelloState(board({ d4: "W", e4: "B", d5: "B" }))).toThrow(/centre/);
  });
});

describe("house bots", () => {
  const minimax = OTHELLO_HOUSE_BOTS["search-engine"].create;
  const deep = OTHELLO_HOUSE_BOTS["strong-engine"].create;

  it("take a move that wins on the spot", () => {
    // b2 flips both white discs (c3, d4 against e5), which ends the game; c4 and d3 flip only d4.
    const s = createOthelloState(board({ c3: "W", d4: "W", e4: "B", d5: "B", e5: "B" }));
    expect(othelloLegalMoves(s)).toEqual(expect.arrayContaining(["b2", "d3", "c4"]));
    expect(minimax(seededRng(1))(s).square).toBe("b2");
    expect(deep(seededRng(1))(s).square).toBe("b2");
  });

  it("pass when they must", () => {
    const s = createOthelloState(BLACK_STUCK);
    for (const bot of Object.values(OTHELLO_HOUSE_BOTS)) expect(bot.create(seededRng(1))(s).square).toBe("pass");
  });

  it("Minimax beats Random Mover with either colour", () => {
    for (let g = 0; g < 4; g++) {
      const minimaxSeat = g % 2 ? "white" : "black";
      const bots = { [minimaxSeat]: minimax(seededRng(g)), [minimaxSeat === "black" ? "white" : "black"]: OTHELLO_HOUSE_BOTS["random-mover"].create(seededRng(100 + g)) };
      let s = createOthelloState();
      while (!othelloOver(s.board)) s = applyOthelloMove(s, bots[s.currentPlayer](s).square);
      expect(done(s).result?.winnerId).toBe(minimaxSeat);
    }
  });

  it("the same seed plays the same move", () => {
    const s = play("d3", "c5");
    expect(deep(seededRng(7))(s)).toEqual(deep(seededRng(7))(s));
  });
});

describe("arena", () => {
  it("plays a code bot against Minimax to the end", async () => {
    const { match } = createMatch({
      game: "othello",
      black: { kind: "code", name: "First legal", code: "export default (s) => s.legalMoves[0]" },
      white: { kind: "house", bot: "search-engine" },
      turnTimeoutMs: 5000,
    });
    expect(match).toMatchObject({ game: "othello", players: { black: { name: "First legal" }, white: { name: "Minimax" } }, position: OTHELLO_START });
    const end = await finished(match.id);
    expect(end).toMatchObject({ status: "completed", result: { reason: expect.stringMatching(/disc count/) } });
  }, 30_000);

  it("lets an external agent play black by square", async () => {
    const { match, tokens } = createMatch({ game: "othello", black: { kind: "external" }, white: { kind: "house", bot: "random-mover" } });
    const view = await waitForTurn(match.id, tokens.black, 2000);
    expect(view).toMatchObject({ game: "othello", status: "your-turn", you: "black", opponent: "Random Mover", legalMoves: ["d3", "c4", "f5", "e6"], discs: { black: 2, white: 2 } });
    expect(view.board).toContain("a b c d e f g h");
    expect(view.rules).toMatch(/"pass"/);
    expect(submitMove(match.id, tokens.black, "D3")).toEqual({ san: "d3" });
    expect(() => submitMove(match.id, tokens.black, "c4")).toThrow(ArenaError); // not black's turn any more
    const next = await waitForTurn(match.id, tokens.black, 2000);
    expect(next.moveHistory[0]).toBe("d3");
    expect(next.position[19]).toBe("B");
  });

  it("asks for the right seats and rejects a finished start position", () => {
    expect(() => createMatch({ game: "othello", red: { kind: "external" }, yellow: { kind: "external" } })).toThrow(/black and white/);
    expect(() => createMatch({ game: "othello", black: { kind: "external" }, white: { kind: "external" }, startPosition: "B".repeat(64) })).toThrow(/already over/);
  });
});
