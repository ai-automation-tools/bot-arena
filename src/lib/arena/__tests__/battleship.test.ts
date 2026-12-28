/**
 * @jest-environment node
 *
 * Battleship: placement phase, firing phase (shots at B7), per-seat hidden-information view (no
 * opponent ship leaks in position, board, extraView or moveHistory), zero-cheat house-bot proof,
 * and the arena running external, code and house seats.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seededRng } from "../../house-bots";
import {
  BATTLESHIP_HOUSE_BOTS, BS_START, FLEET, applyBattleshipMove, battleshipBoardText, battleshipExtraView,
  battleshipLegalMoves, battleshipPhase, battleshipPosition, battleshipProtocol, battleshipVisibleHistory,
  battleshipWinner, bsSquareIndex, createBattleshipState, parseBattleshipMove, type BattleshipState,
} from "../../protocols/battleship";
import { ArenaError, createMatch, getMatch, resign, submitMove, waitForTurn } from "../arena";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arena-battleship-"));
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

const BLUE_FLEET = ["A1H", "A3H", "A5H", "A7H", "A9H"]; // rows 1,3,5,7,9 starting at A
const RED_FLEET = ["F1H", "F3H", "F5H", "F7H", "F9H"];  // rows 1,3,5,7,9 starting at F

function placedGame(blue = BLUE_FLEET, red = RED_FLEET): BattleshipState {
  let s = createBattleshipState();
  for (let i = 0; i < FLEET.length; i++) {
    s = applyBattleshipMove(s, blue[i]);
    s = applyBattleshipMove(s, red[i]);
  }
  return s;
}

describe("rules", () => {
  it("runs a 10-ply placement phase alternating blue and red, then transitions to battle", () => {
    let s = createBattleshipState();
    expect(battleshipPhase(s)).toBe("placement");
    expect(s.currentPlayer).toBe("blue");
    // Carrier (length 5): 6 horizontal starts per row (60) + 6 vertical starts per col (60) = 120 legal placements.
    expect(battleshipLegalMoves(s)).toHaveLength(120);
    expect(parseBattleshipMove(s, " a1 h ")).toEqual({ move: { notation: "A1H" }, san: "A1H" });
    expect(parseBattleshipMove(s, "G1H")).toHaveProperty("error"); // out of bounds for length 5
    expect(parseBattleshipMove(s, "B7")).toHaveProperty("error");  // shot notation refused during placement

    s = applyBattleshipMove(s, "A1H"); // blue Carrier on A1..E1
    s = applyBattleshipMove(s, "F1H"); // red Carrier on F1..J1
    // Blue cannot overlap its Carrier on A1.
    expect(parseBattleshipMove(s, "A1V")).toHaveProperty("error");
    expect(parseBattleshipMove(s, "C1V")).toHaveProperty("error");

    const battle = placedGame();
    expect(battleshipPhase(battle)).toBe("battle");
    expect(battle.currentPlayer).toBe("blue");
    expect(battleshipLegalMoves(battle)).toHaveLength(100);
    expect(battleshipLegalMoves(battle)).toContain("B7");
    expect(parseBattleshipMove(battle, "b7")).toEqual({ move: { notation: "B7" }, san: "B7" });
  });

  it("tells each seat in its board text which enemy ships it has sunk, and nothing about the rest", () => {
    let s = placedGame();
    expect(battleshipBoardText(createBattleshipState(), "blue")).not.toContain("Enemy ships sunk");
    expect(battleshipBoardText(s, "blue")).toContain("Enemy ships sunk: none. Still afloat: Carrier (5), Battleship (4), Cruiser (3), Submarine (3), Destroyer (2).");
    for (const shot of ["F9", "J10"]) s = applyBattleshipMove(s, shot);
    expect(battleshipBoardText(s, "blue")).toContain("Enemy ships sunk: none."); // a hit alone names no ship
    s = applyBattleshipMove(s, "G9");
    expect(battleshipBoardText(s, "blue")).toContain("Enemy ships sunk: Destroyer (F9 G9). Still afloat: Carrier (5), Battleship (4), Cruiser (3), Submarine (3).");
    expect(battleshipBoardText(s, "red")).toContain("Enemy ships sunk: none.");
    expect(battleshipBoardText(s)).not.toContain("Enemy ships sunk");
  });

  it("records hits, misses, sunk ships and ends when all 5 opponent ships are sunk", () => {
    let s = placedGame();
    // Blue fires at B7 (miss: red's ships start at col F), Red fires at A1 (hit on blue Carrier).
    s = applyBattleshipMove(s, "B7");
    expect(s.lastShot).toEqual({ by: "blue", square: "B7", result: "miss" });
    s = applyBattleshipMove(s, "A1");
    expect(s.lastShot).toEqual({ by: "red", square: "A1", result: "hit" });
    // Cannot shoot the same square twice.
    expect(parseBattleshipMove(s, "B7")).toHaveProperty("error");

    // Sink red's Destroyer on F9, G9.
    s = applyBattleshipMove(s, "F9");
    expect(s.lastShot).toEqual({ by: "blue", square: "F9", result: "hit" });
    s = applyBattleshipMove(s, "J10");
    s = applyBattleshipMove(s, "G9");
    expect(s.lastShot).toEqual({ by: "blue", square: "G9", result: "hit", sunk: "destroyer" });

    // Sink all remaining red ship cells; blue wins immediately on the 17th hit.
    const restRed = [
      "F1", "G1", "H1", "I1", "J1",
      "F3", "G3", "H3", "I3",
      "F5", "G5", "H5",
      "F7", "G7", "H7",
    ];
    let redShotIdx = 10; // B2 onward (avoids A1 and J10)
    // Play cleanly turn-by-turn until blue sinks the last red cell.
    for (const sq of restRed) {
      while (s.shots.red.includes(redShotIdx)) redShotIdx++;
      s = applyBattleshipMove(s, battleshipLegalMoves(s).find((m) => bsSquareIndex(m) === redShotIdx)!);
      redShotIdx++;
      s = applyBattleshipMove(s, sq);
    }
    expect(battleshipWinner(s)).toBe("blue");
    expect(battleshipLegalMoves(s)).toEqual([]);
    expect(battleshipProtocol.checkCompletion(s, [])).toMatchObject({
      complete: true,
      result: { outcome: "win", winnerId: "blue", loserId: "red", reason: "all ships sunk" },
    });
    expect(battleshipProtocol.validateMove(s, { notation: "C3" }, "red")).toMatchObject({ legal: false, violations: ["GAME_OVER"] });
  });

  it("refuses wrong player and unsupported custom start positions", () => {
    const s = createBattleshipState();
    expect(battleshipProtocol.validateMove(s, { notation: "A1H" }, "red")).toMatchObject({ legal: false, violations: ["WRONG_PLAYER"] });
    expect(() => createBattleshipState("bad")).toThrow(/empty waters/);
    expect(createBattleshipState(BS_START).currentPlayer).toBe("blue");
  });
});

describe("per-seat hidden-information view", () => {
  it("hides opponent unhit ships and placement history from each seat while showing own fleet and shots", () => {
    let s = placedGame();
    s = applyBattleshipMove(s, "F1"); // blue hits red Carrier at F1
    s = applyBattleshipMove(s, "J10"); // red misses blue

    // Blue's position: own fleet has C/B/R/S/D; enemy target grid has ONLY ".", "o", "X" (zero ship letters).
    const [blueOwn, blueTarget] = battleshipPosition(s, "blue").split("/");
    expect(blueOwn).toMatch(/[CBRSD]/);
    expect(blueTarget).toMatch(/^[.oX]{100}$/);
    expect(blueTarget[bsSquareIndex("F1")]).toBe("X");
    expect(blueTarget[bsSquareIndex("G1")]).toBe("."); // unhit part of red's Carrier is hidden!

    // Red's position: own fleet shows red's ships and blue's hit at F1; red's target grid hides blue's ships.
    const [redOwn, redTarget] = battleshipPosition(s, "red").split("/");
    expect(redOwn[bsSquareIndex("F1")]).toBe("X");
    expect(redOwn[bsSquareIndex("G1")]).toBe("C");
    expect(redTarget).toMatch(/^[.oX]{100}$/);
    expect(redTarget[bsSquareIndex("A1")]).toBe("."); // blue's Carrier at A1 is hidden!
    expect(redTarget[bsSquareIndex("J10")]).toBe("o");

    // Visible history redacts ONLY opponent placement moves.
    const blueHist = battleshipVisibleHistory(s, "blue");
    expect(blueHist.slice(0, 10)).toEqual(["A1H", "placed", "A3H", "placed", "A5H", "placed", "A7H", "placed", "A9H", "placed"]);
    expect(blueHist.slice(10)).toEqual(["F1", "J10"]);
    const redHist = battleshipVisibleHistory(s, "red");
    expect(redHist.slice(0, 10)).toEqual(["placed", "F1H", "placed", "F3H", "placed", "F5H", "placed", "F7H", "placed", "F9H"]);
    expect(redHist.slice(10)).toEqual(["F1", "J10"]);

    // Text board labels seat views accurately and never prints enemy ship codes on the right half.
    const blueText = battleshipBoardText(s, "blue");
    expect(blueText).toContain("YOUR FLEET (blue)");
    expect(blueText).toContain("ENEMY WATERS (your shots)");
    for (const line of blueText.split("\n").slice(2, 12)) { // the ten grid rows; the line below names only sunk ships' squares
      const rightHalf = line.slice(28);
      expect(rightHalf).not.toMatch(/[CBRSD]/);
    }

    // Extra view only exposes sunk opponent ships, never unsunk coordinates.
    const blueExtra = battleshipExtraView(s, "blue");
    expect(blueExtra.opponentShipsSunk).toEqual([]);
    expect(blueExtra.opponentShipsRemaining).toEqual([5, 4, 3, 3, 2]);
    expect(JSON.stringify(blueExtra)).not.toContain("G1");
  });
});

describe("house bots", () => {
  it("never peek at hidden opponent ships: identical view produces identical move", () => {
    // Two games where blue's fleet and blue's shots (one miss at B2) are identical,
    // while red's unhit fleet is in completely different places.
    let sA = placedGame(BLUE_FLEET, ["F1H", "F3H", "F5H", "F7H", "F9H"]);
    let sB = placedGame(BLUE_FLEET, ["J1V", "H1V", "F4V", "D6V", "B8V"]);
    sA = applyBattleshipMove(applyBattleshipMove(sA, "B2"), "J10");
    sB = applyBattleshipMove(applyBattleshipMove(sB, "B2"), "J10");
    expect(battleshipPosition(sA, "blue")).toBe(battleshipPosition(sB, "blue"));

    for (const bot of Object.values(BATTLESHIP_HOUSE_BOTS)) {
      expect(bot.create(seededRng(42))(sA)).toEqual(bot.create(seededRng(42))(sB));
    }
  });

  it("Hunt & Target and Probability Density finish off an inline hit", () => {
    let s = placedGame();
    // Blue hits F1 and G1 on red's Carrier (F1..J1). Next shot should be H1 (inline; E1 is also inline).
    s = applyBattleshipMove(s, "F1");
    s = applyBattleshipMove(s, "J10");
    s = applyBattleshipMove(s, "G1");
    s = applyBattleshipMove(s, "I10");
    const huntPick = BATTLESHIP_HOUSE_BOTS["search-engine"].create(seededRng(1))(s).notation;
    const probPick = BATTLESHIP_HOUSE_BOTS["strong-engine"].create(seededRng(1))(s).notation;
    expect(["E1", "H1"]).toContain(huntPick);
    expect(["E1", "H1"]).toContain(probPick);
  });

  it("Hunt & Target beats Random Mover with either colour", () => {
    for (let g = 0; g < 4; g++) {
      const seat = g % 2 ? "red" : "blue";
      const bots = {
        [seat]: BATTLESHIP_HOUSE_BOTS["search-engine"].create(seededRng(g + 1)),
        [seat === "blue" ? "red" : "blue"]: BATTLESHIP_HOUSE_BOTS["random-mover"].create(seededRng(100 + g)),
      };
      let s = createBattleshipState();
      while (!battleshipWinner(s)) s = applyBattleshipMove(s, bots[s.currentPlayer](s).notation);
      expect(battleshipWinner(s)).toBe(seat);
    }
  });
});

describe("arena", () => {
  it("plays a code bot against Hunt & Target to completion", async () => {
    const { match } = createMatch({
      game: "battleship",
      blue: { kind: "code", name: "First legal", code: "export default (s) => s.legalMoves[0]" },
      red: { kind: "house", bot: "search-engine" },
      turnTimeoutMs: 5000,
    });
    expect(match).toMatchObject({ game: "battleship", players: { blue: { name: "First legal" }, red: { name: "Hunt & Target" } } });
    const end = await finished(match.id);
    expect(end).toMatchObject({ status: "completed", result: { reason: "all ships sunk" } });
  }, 30_000);

  it("enforces the per-seat hidden-information view between two external agents", async () => {
    const { match, tokens } = createMatch({
      game: "battleship",
      blue: { kind: "external", name: "Blue Agent" },
      red: { kind: "external", name: "Red Agent" },
    });

    const blueTurn1 = await waitForTurn(match.id, tokens.blue, 2000);
    expect(blueTurn1).toMatchObject({
      game: "battleship",
      status: "your-turn",
      you: "blue",
      phase: "placement",
      nextShip: { id: "carrier", name: "Carrier", length: 5 },
    });
    expect(submitMove(match.id, tokens.blue, "A1H")).toEqual({ san: "A1H" });

    // Red's turn: Blue's placement MUST be redacted to "placed" and hidden from Red's position/board.
    const redTurn1 = await waitForTurn(match.id, tokens.red, 2000);
    expect(redTurn1.moveHistory).toEqual(["placed"]);
    expect(redTurn1.lastMove).toBe("placed");
    expect(redTurn1.position.split("/")[1]).toBe(".".repeat(100));
    expect(redTurn1.board).not.toContain("A1H");
    expect(submitMove(match.id, tokens.red, "F1H")).toEqual({ san: "F1H" });

    // Blue's second turn: Blue sees its own "A1H" and Red's redacted "placed".
    const blueTurn2 = await waitForTurn(match.id, tokens.blue, 2000);
    expect(blueTurn2.moveHistory).toEqual(["A1H", "placed"]);
    expect(blueTurn2.position.split("/")[0].slice(0, 5)).toBe("CCCCC");
    expect(blueTurn2.position.split("/")[1]).toBe(".".repeat(100));

    // Resigning finishes the match and reveals both fleets in the final view.
    const finalView = resign(match.id, tokens.blue);
    expect(finalView.status).toBe("finished");
    expect(finalView.moveHistory).toEqual(["A1H", "F1H"]);
    expect(finalView.position.split("/")[1].slice(5, 10)).toBe("CCCCC");
    expect(() => submitMove(match.id, tokens.red, "A2H")).toThrow(ArenaError);
  });

  it("asks for blue and red seats", () => {
    expect(() => createMatch({ game: "battleship", white: { kind: "external" }, black: { kind: "external" } })).toThrow(/blue and red/);
  });
});
