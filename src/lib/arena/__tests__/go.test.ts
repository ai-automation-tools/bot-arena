/**
 * @jest-environment node
 *
 * Go (9x9): captures, suicide, simple ko and multi-move positional superko, passing, area scoring
 * with 7.5 komi, coordinates skipping "i", house bots, and the arena.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seededRng } from "../../house-bots";
import {
  GO_HOUSE_BOTS, GO_KOMI, GO_START, applyGoMove, createGoState, goBoardText, goLegalMoves, goOver,
  goPointIndex, goProtocol, goScore, parseGoMove, type GoState,
} from "../../protocols/go";
import { ArenaError, createMatch, getMatch, resign, submitMove, waitForTurn } from "../arena";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arena-go-"));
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

function board(stones: Record<string, "B" | "W">): string {
  const cells = [...".".repeat(81)];
  for (const [pt, s] of Object.entries(stones)) cells[goPointIndex(pt)] = s;
  return cells.join("");
}

const play = (start: GoState, ...moves: string[]) => moves.reduce((s, m) => applyGoMove(s, m), start);
const done = (s: GoState) => goProtocol.checkCompletion(s, []);

describe("rules", () => {
  it("starts empty with 82 legal moves (a9-j1 skipping i, plus pass) and black to move", () => {
    const s = createGoState();
    expect(s.board).toBe(GO_START);
    expect(s.currentPlayer).toBe("black");
    const legal = goLegalMoves(s);
    expect(legal).toHaveLength(82);
    expect(legal).toContain("e5");
    expect(legal).toContain("j9");
    expect(legal).toContain("pass");
    expect(legal).not.toContain("i5");
    expect(parseGoMove(s, "i5")).toMatchObject({ error: expect.stringContaining('skip "i"') });
  });

  it("captures stones with zero liberties and refuses suicide unless it captures", () => {
    // White stone at a9 surrounded on b9; black plays a8 to capture a9.
    const s = createGoState(board({ a9: "W", b9: "B" }));
    const after = applyGoMove(s, "a8");
    expect(after.board[goPointIndex("a9")]).toBe(".");
    expect(after.captures).toEqual({ black: 1, white: 0 });

    // Suicide in corner: white at a8 and b9; black cannot play a9 (0 liberties, captures nothing).
    const suicidePos = createGoState(board({ a8: "W", b9: "W" }));
    expect(goLegalMoves(suicidePos)).not.toContain("a9");
    expect(parseGoMove(suicidePos, "a9")).toHaveProperty("error");

    // Capturing into an eye is NOT suicide: white at b9 and a8 are themselves in atari (black at c9, b8, a7).
    const snapCapture = createGoState(board({ b9: "W", a8: "W", c9: "B", b8: "B", a7: "B" }));
    expect(goLegalMoves(snapCapture)).toContain("a9");
    const captured = applyGoMove(snapCapture, "a9");
    expect(captured.board[goPointIndex("b9")]).toBe(".");
    expect(captured.board[goPointIndex("a8")]).toBe(".");
    expect(captured.board[goPointIndex("a9")]).toBe("B");
    expect(captured.captures.black).toBe(2);
  });

  it("enforces simple ko and multi-move positional superko", () => {
    // Classic ko shape: black captures white at d5 by playing e5; white cannot immediately recapture at d5.
    const koStart = createGoState(board({
      d6: "B", c5: "B", d4: "B", e6: "W", f5: "W", e4: "W", d5: "W",
    }));
    const afterCap = applyGoMove(koStart, "e5");
    expect(afterCap.board[goPointIndex("d5")]).toBe(".");
    expect(goLegalMoves(afterCap)).not.toContain("d5");

    // Playing elsewhere first changes the board, allowing white to recapture later unless it repeats an earlier state.
    const afterThreat = play(afterCap, "a1", "j9");
    expect(goLegalMoves(afterThreat)).toContain("d5");

    // Triple-ko positional superko: 6 moves with zero immediate ko recaptures, where move 6 would recreate B0.
    const tripleKo = createGoState(board({
      // Ko 1 around d8/e8 (d8=W, black captures via e8)
      d9: "B", c8: "B", d7: "B", e9: "W", f8: "W", e7: "W", d8: "W",
      // Ko 2 around d5/e5 (e5=B, white captures via d5)
      d6: "B", c5: "B", d4: "B", e6: "W", f5: "W", e4: "W", e5: "B",
      // Ko 3 around d2/e2 (d2=W, black captures via e2)
      d3: "B", c2: "B", d1: "B", e3: "W", f2: "W", e1: "W", d2: "W",
    }));
    const s5 = play(tripleKo, "e8", "d5", "e2", "d8", "e5");
    expect(goLegalMoves(s5)).not.toContain("d2");
    expect(parseGoMove(s5, "d2")).toHaveProperty("error");
  });

  it("ends on two consecutive passes and scores area with 7.5 komi", () => {
    // Empty board double-pass: white wins by komi alone.
    const emptyEnd = play(createGoState(), "pass", "pass");
    expect(goOver(emptyEnd)).toBe(true);
    expect(goLegalMoves(emptyEnd)).toEqual([]);
    expect(done(emptyEnd)).toMatchObject({
      complete: true,
      result: { outcome: "win", winnerId: "white", loserId: "black", reason: `area score, ${GO_KOMI} to 0 (${GO_KOMI} komi)` },
    });

    // A stone play after one pass resets consecutivePasses.
    const onePass = play(createGoState(), "pass", "e5");
    expect(onePass.consecutivePasses).toBe(0);
    expect(goOver(onePass)).toBe(false);

    // Territory scoring: Black walls column e (e1..e9, 9 stones + 36 empty on a-d = 45);
    // White walls column f (f1..f9, 9 stones + 27 empty on g-j = 36, plus 7.5 komi = 43.5).
    const wall: Record<string, "B" | "W"> = {};
    for (let r = 1; r <= 9; r++) {
      wall[`e${r}`] = "B";
      wall[`f${r}`] = "W";
    }
    const sc = goScore(board(wall));
    expect(sc).toEqual({ black: 45, white: 43.5, komi: 7.5 });
    const wallEnd = play(createGoState(board(wall)), "pass", "pass");
    expect(done(wallEnd)).toMatchObject({
      complete: true,
      result: { outcome: "win", winnerId: "black", reason: "area score, 45 to 43.5 (7.5 komi)" },
    });

    // Neutral territory touching both colours counts for neither.
    expect(goScore(board({ a9: "B", j1: "W" }))).toEqual({ black: 1, white: 8.5, komi: 7.5 });
  });

  it("draws a text board with coordinates a-h, j and rows 9-1", () => {
    const s = applyGoMove(createGoState(), "e5");
    const lines = goBoardText(s.board).split("\n");
    expect(lines[0]).toBe("  a b c d e f g h j");
    expect(lines[5]).toBe("5 . . . . B . . . .");
    expect(lines[9]).toBe("1 . . . . . . . . .");
  });

  it("refuses bad start positions, wrong seats and moves after the game ends", () => {
    expect(() => createGoState("..")).toThrow(/81 cells/);
    expect(() => createGoState(board({ a9: "W", a8: "B", b9: "B" }))).toThrow(/no liberties/);
    expect(goProtocol.validateMove(createGoState(), { point: "e5" }, "white")).toMatchObject({ legal: false, violations: ["WRONG_PLAYER"] });
    const ended = play(createGoState(), "pass", "pass");
    expect(goProtocol.validateMove(ended, { point: "pass" }, "black")).toMatchObject({ legal: false, violations: ["GAME_OVER"] });
  });
});

describe("house bots", () => {
  const tactical = GO_HOUSE_BOTS["search-engine"].create;
  const mc = GO_HOUSE_BOTS["strong-engine"].create;

  it("captures an enemy group in atari", () => {
    const single = createGoState(board({ a9: "W", b9: "B" }));
    expect(tactical(seededRng(1))(single).point).toBe("a8");
    // Four-stone white group in the corner with a single liberty at a6.
    const bigGroup = createGoState(board({ a9: "W", a8: "W", a7: "W", b9: "W", c9: "B", b8: "B", b7: "B", c8: "B" }));
    expect(tactical(seededRng(1))(bigGroup).point).toBe("a6");
    expect(mc(seededRng(1))(bigGroup).point).toBe("a6");
  });

  it("Tactical Bot beats Random Mover with either colour", () => {
    for (let g = 0; g < 4; g++) {
      const seat = g % 2 ? "white" : "black";
      const bots = {
        [seat]: tactical(seededRng(g + 1)),
        [seat === "black" ? "white" : "black"]: GO_HOUSE_BOTS["random-mover"].create(seededRng(100 + g)),
      };
      let s = createGoState();
      while (!goOver(s) && s.moveHistory.length < 200) s = applyGoMove(s, bots[s.currentPlayer](s).point);
      expect(goOver(s)).toBe(true);
      expect(done(s).result?.winnerId).toBe(seat);
    }
  });

  it("same seed plays the same move", () => {
    const s = play(createGoState(), "e5", "c3");
    expect(mc(seededRng(7))(s)).toEqual(mc(seededRng(7))(s));
  });
});

describe("arena", () => {
  it("plays a code bot against Tactical Bot to the end", async () => {
    const { match } = createMatch({
      game: "go",
      black: { kind: "code", name: "Pass bot", code: 'export default () => "pass"' },
      white: { kind: "house", bot: "search-engine" },
      turnTimeoutMs: 5000,
    });
    expect(match).toMatchObject({ game: "go", players: { black: { name: "Pass bot" }, white: { name: "Tactical Bot" } }, position: GO_START });
    const end = await finished(match.id);
    expect(end).toMatchObject({ status: "completed", result: { winner: "white", reason: expect.stringMatching(/area score/) } });
  }, 30_000);

  it("lets an external agent play black and sees captures and score", async () => {
    const { match, tokens } = createMatch({ game: "go", black: { kind: "external" }, white: { kind: "house", bot: "random-mover" } });
    const view = await waitForTurn(match.id, tokens.black, 2000);
    expect(view).toMatchObject({
      game: "go",
      status: "your-turn",
      you: "black",
      opponent: "Random Mover",
      captures: { black: 0, white: 0 },
      score: { black: 0, white: 7.5, komi: 7.5 },
    });
    expect(view.board).toContain("a b c d e f g h j");
    expect(submitMove(match.id, tokens.black, "E5")).toEqual({ san: "e5" });
    expect(() => submitMove(match.id, tokens.black, "c3")).toThrow(ArenaError);
    const next = await waitForTurn(match.id, tokens.black, 2000);
    expect(next.moveHistory[0]).toBe("e5");
    expect(next.position[goPointIndex("e5")]).toBe("B");
    resign(match.id, tokens.black);
  });

  it("asks for the right seats", () => {
    expect(() => createMatch({ game: "go", red: { kind: "external" }, yellow: { kind: "external" } })).toThrow(/black and white/);
  });
});
