/**
 * @jest-environment node
 *
 * Checkers (English draughts): mandatory captures, multi-jumps, kings and crowning-ends-turn,
 * every way a game ends (capture, blocked, 40-move draw), start positions, house bots, and the arena.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seededRng } from "../../house-bots";
import {
  CHECKERS_HOUSE_BOTS, CHECKERS_START, QUIET_PLY_LIMIT, applyCheckersMove, checkersBoardText, checkersLegalMoves,
  checkersOver, checkersProtocol, checkersSquareIndex, createCheckersState, parseCheckersMove,
  type CheckersState,
} from "../../protocols/checkers";
import { ArenaError, createMatch, getMatch, resign, submitMove, waitForTurn } from "../arena";
import { moveInputSchema } from "../schema";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arena-checkers-"));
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

function board(pieces: Record<string, "b" | "B" | "w" | "W">): string {
  const cells = [...".".repeat(64)];
  for (const [sq, p] of Object.entries(pieces)) cells[checkersSquareIndex(sq)] = p;
  return cells.join("");
}

const done = (s: CheckersState) => checkersProtocol.checkCompletion(s, []);

describe("rules", () => {
  it("starts with 12 men each on dark squares, black to move with 7 opening moves", () => {
    const s = createCheckersState();
    expect(s.board).toBe(CHECKERS_START);
    expect(s.currentPlayer).toBe("black");
    expect([...s.board].filter((c) => c === "b")).toHaveLength(12);
    expect([...s.board].filter((c) => c === "w")).toHaveLength(12);
    expect(checkersLegalMoves(s)).toEqual(["a3-b4", "c3-b4", "c3-d4", "e3-d4", "e3-f4", "g3-f4", "g3-h4"]);
  });

  it("moves diagonally, alternates black and white, and accepts bare or uppercase notation", () => {
    const s = createCheckersState();
    expect(parseCheckersMove(s, " A3B4 ")).toEqual({ move: { notation: "a3-b4" }, san: "a3-b4" });
    const after = applyCheckersMove(s, "a3-b4");
    expect(after.currentPlayer).toBe("white");
    expect(after.board[checkersSquareIndex("a3")]).toBe(".");
    expect(after.board[checkersSquareIndex("b4")]).toBe("b");
    expect(after.quietPlies).toBe(1);
  });

  it("makes captures and complete multi-jumps mandatory (a3xc5xe7)", () => {
    // Black man at a3 can double-jump over b4 and d6 to e7; another black man at g3 could step quietly.
    const s = createCheckersState(board({ a3: "b", g3: "b", b4: "w", d6: "w" }));
    expect(checkersLegalMoves(s)).toEqual(["a3xc5xe7"]);
    expect(parseCheckersMove(s, "g3-h4")).toMatchObject({ error: expect.stringContaining("Captures are mandatory") });
    expect(parseCheckersMove(s, "a3xc5")).toHaveProperty("error"); // must complete the multi-jump
    expect(moveInputSchema.safeParse("a3xc5xe7").success).toBe(true);

    const after = applyCheckersMove(s, "a3xc5xe7");
    expect(after.board).toBe(board({ e7: "b", g3: "b" }));
    expect(after.quietPlies).toBe(0);
    expect(done(after)).toMatchObject({ complete: true, result: { outcome: "win", winnerId: "black", reason: "all pieces captured" } });
  });

  it("crowns a man on the back rank and ends the turn immediately on crowning jumps", () => {
    // Black man at d6 jumps e7 to f8 and crowns, even though g7 has another white piece behind it.
    const s = createCheckersState(board({ d6: "b", e7: "w", g7: "w" }));
    expect(checkersLegalMoves(s)).toEqual(["d6xf8"]);
    const after = applyCheckersMove(s, "d6xf8");
    expect(after.board[checkersSquareIndex("f8")]).toBe("B");
    expect(after.board[checkersSquareIndex("g7")]).toBe("w"); // not captured on the crowning turn
    expect(after.quietPlies).toBe(0);

    // A quiet promotion also resets quietPlies.
    const q: CheckersState = { ...createCheckersState(board({ e7: "b", a7: "w" })), quietPlies: 20 };
    const promoted = applyCheckersMove(q, "e7-f8");
    expect(promoted.board[checkersSquareIndex("f8")]).toBe("B");
    expect(promoted.quietPlies).toBe(0);
  });

  it("lets kings move and multi-jump backwards, including a loop back to the starting square", () => {
    const s = createCheckersState(board({ c3: "B", d4: "w", d6: "w", b6: "w", b4: "w" }));
    const legal = checkersLegalMoves(s);
    expect(legal).toContain("c3xe5xc7xa5xc3");
    expect(legal).toContain("c3xa5xc7xe5xc3");
    expect(moveInputSchema.safeParse("c3xe5xc7xa5xc3").success).toBe(true);
    const after = applyCheckersMove(s, "c3xe5xc7xa5xc3");
    expect(after.board).toBe(board({ c3: "B" }));
  });

  it("wins when the opponent is blocked with pieces still on the board", () => {
    // White man at h8 is blocked by black pieces at g7 and f6; black steps e5-f6? Better: white at a7 blocked by b6, c5.
    const s = createCheckersState(board({ b6: "b", a5: "b", c5: "b", a7: "w" }));
    // It is black's turn; let's check a position where white has no legal moves after black steps.
    const blocked: CheckersState = { ...createCheckersState(board({ a7: "w", b6: "b", c5: "b" })), currentPlayer: "white" };
    expect(checkersLegalMoves(blocked)).toEqual([]);
    expect(done(blocked)).toMatchObject({ complete: true, result: { outcome: "win", winnerId: "black", loserId: "white", reason: "no legal moves" } });
    expect(checkersLegalMoves(s).length).toBeGreaterThan(0);
  });

  it("draws after 40 moves each side (80 plies) without a capture or promotion", () => {
    let s: CheckersState = createCheckersState(board({ a1: "B", h8: "W" }));
    const cycle = ["a1-b2", "h8-g7", "b2-a1", "g7-h8"];
    for (let i = 0; i < QUIET_PLY_LIMIT; i++) {
      expect(done(s)).toEqual({ complete: false });
      s = applyCheckersMove(s, cycle[i % 4]);
    }
    expect(s.quietPlies).toBe(QUIET_PLY_LIMIT);
    expect(checkersOver(s)).toBe(true);
    expect(checkersLegalMoves(s)).toEqual([]);
    expect(done(s)).toMatchObject({ complete: true, result: { outcome: "draw", reason: "40-move rule" } });
    expect(checkersProtocol.validateMove(s, { notation: "a1-b2" }, "black")).toMatchObject({ legal: false, violations: ["GAME_OVER"] });
  });

  it("draws a text board with ranks 8-1 and files a-h", () => {
    const lines = checkersBoardText(CHECKERS_START).split("\n");
    expect(lines[0]).toBe("8 . w . w . w . w");
    expect(lines[7]).toBe("1 b . b . b . b .");
    expect(lines[8]).toBe("  a b c d e f g h");
  });

  it("refuses bad start positions and wrong seats", () => {
    expect(() => createCheckersState("..")).toThrow(/64 cells/);
    expect(() => createCheckersState(board({ a8: "b" }))).toThrow(/light square/);
    expect(() => createCheckersState(board({ b8: "b" }))).toThrow(/uncrowned black man/);
    expect(() => createCheckersState(board({ a1: "w" }))).toThrow(/uncrowned white man/);
    expect(checkersProtocol.validateMove(createCheckersState(), { notation: "a3-b4" }, "white")).toMatchObject({ legal: false, violations: ["WRONG_PLAYER"] });
  });
});

describe("house bots", () => {
  const minimax = CHECKERS_HOUSE_BOTS["search-engine"].create;
  const deep = CHECKERS_HOUSE_BOTS["strong-engine"].create;

  it("takes a winning double jump over a single jump", () => {
    // Black at a3 can double-jump a3xc5xe7 capturing both white pieces, or c3xa5 capturing only one.
    const s = createCheckersState(board({ a3: "b", c3: "b", b4: "w", d6: "w" }));
    expect(minimax(seededRng(1))(s).notation).toBe("a3xc5xe7");
    expect(deep(seededRng(1))(s).notation).toBe("a3xc5xe7");
  });

  it("Minimax beats Random Mover with either colour", () => {
    for (let g = 0; g < 4; g++) {
      const minimaxSeat = g % 2 ? "white" : "black";
      const bots = {
        [minimaxSeat]: minimax(seededRng(g + 1)),
        [minimaxSeat === "black" ? "white" : "black"]: CHECKERS_HOUSE_BOTS["random-mover"].create(seededRng(100 + g)),
      };
      let s = createCheckersState();
      while (!checkersOver(s)) s = applyCheckersMove(s, bots[s.currentPlayer](s).notation);
      expect(done(s).result?.winnerId).toBe(minimaxSeat);
    }
  });

  it("same seed plays the same move", () => {
    const s = applyCheckersMove(createCheckersState(), "c3-d4");
    expect(deep(seededRng(5))(s)).toEqual(deep(seededRng(5))(s));
  });
});

describe("arena", () => {
  it("plays a code bot against Minimax to the end", async () => {
    const { match } = createMatch({
      game: "checkers",
      black: { kind: "code", name: "First legal", code: "export default (s) => s.legalMoves[0]" },
      white: { kind: "house", bot: "search-engine" },
      turnTimeoutMs: 5000,
    });
    expect(match).toMatchObject({ game: "checkers", players: { black: { name: "First legal" }, white: { name: "Minimax" } }, position: CHECKERS_START });
    const end = await finished(match.id);
    expect(end).toMatchObject({ status: "completed", result: { reason: expect.stringMatching(/all pieces captured|no legal moves|40-move rule/) } });
  }, 30_000);

  it("lets an external agent play black and sees pieces and quietPlies", async () => {
    const { match, tokens } = createMatch({ game: "checkers", black: { kind: "external" }, white: { kind: "house", bot: "random-mover" } });
    const view = await waitForTurn(match.id, tokens.black, 2000);
    expect(view).toMatchObject({
      game: "checkers",
      status: "your-turn",
      you: "black",
      opponent: "Random Mover",
      pieces: { black: 12, white: 12, kings: { black: 0, white: 0 } },
      quietPlies: 0,
    });
    expect(view.board).toContain("a b c d e f g h");
    expect(submitMove(match.id, tokens.black, "A3-B4")).toEqual({ san: "a3-b4" });
    expect(() => submitMove(match.id, tokens.black, "c3-d4")).toThrow(ArenaError);
    const next = await waitForTurn(match.id, tokens.black, 2000);
    expect(next.moveHistory[0]).toBe("a3-b4");
    resign(match.id, tokens.black);
  });

  it("asks for the right seats and rejects a finished start position", () => {
    expect(() => createMatch({ game: "checkers", red: { kind: "external" }, yellow: { kind: "external" } })).toThrow(/black and white/);
    expect(() => createMatch({ game: "checkers", black: { kind: "external" }, white: { kind: "external" }, startPosition: board({ b2: "b" }) })).toThrow(/already over/);
  });
});
