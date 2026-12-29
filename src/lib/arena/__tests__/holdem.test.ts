/**
 * @jest-environment node
 *
 * Heads-up No-Limit Texas Hold'em: 7-card evaluator, blinds & heads-up turn order, betting/raises/all-ins,
 * seeded deck exact replay, per-seat hidden-information view (hole cards & seed hidden), zero-cheat bots,
 * and arena integration.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seededRng } from "../../house-bots";
import {
  BIG_BLIND, HOLDEM_HOUSE_BOTS, SMALL_BLIND, START_STACK, applyHoldemMove, createHoldemState,
  evaluateHand, holdemBoardText, holdemExtraView, holdemLegalMoves, holdemPosition, holdemProtocol,
  parseHoldemMove, type HoldemState,
} from "../../protocols/holdem";
import { ArenaError, createMatch, getMatch, resign, submitMove, waitForTurn } from "../arena";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arena-holdem-"));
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

describe("hand evaluator", () => {
  it("ranks all nine categories strictly and handles wheel straight, Royal Flush and kickers", () => {
    const hands = [
      evaluateHand(["As", "Ks", "Qs", "Js", "Ts", "2c", "3d"]), // Royal Flush
      evaluateHand(["9h", "8h", "7h", "6h", "5h", "Kc", "2d"]), // Straight Flush
      evaluateHand(["Ac", "Ad", "Ah", "As", "2c", "Kd", "3s"]), // Four of a Kind
      evaluateHand(["Kc", "Kd", "Kh", "2s", "2c", "Qd", "3s"]), // Full House
      evaluateHand(["As", "Js", "9s", "5s", "3s", "Kc", "2d"]), // Flush
      evaluateHand(["9c", "8d", "7h", "6s", "5c", "2d", "2h"]), // Straight
      evaluateHand(["As", "2d", "3h", "4c", "5s", "Kd", "9c"]), // Wheel Straight (A-2-3-4-5)
      evaluateHand(["Qs", "Qd", "Qh", "Ac", "9s", "4d", "2c"]), // Three of a Kind
      evaluateHand(["As", "Ad", "Kc", "Kh", "Qs", "3d", "2c"]), // Two Pair
      evaluateHand(["As", "Ad", "Kc", "9h", "5s", "3d", "2c"]), // One Pair (K kicker)
      evaluateHand(["As", "Ad", "Qc", "9h", "5s", "3d", "2c"]), // One Pair (Q kicker)
      evaluateHand(["As", "Kd", "Jc", "8h", "5s", "3d", "2c"]), // High Card
    ];
    expect(hands[0].name).toBe("Royal Flush");
    expect(hands[6].name).toBe("Straight");
    for (let i = 0; i < hands.length - 1; i++) {
      expect(hands[i].score).toBeGreaterThan(hands[i + 1].score);
    }
    // Identical 5-card board plays tie identically.
    expect(evaluateHand(["2c", "3d", "As", "Ks", "Qs", "Js", "Ts"]).score).toBe(
      evaluateHand(["4c", "5d", "As", "Ks", "Qs", "Js", "Ts"]).score,
    );
  });
});

describe("rules", () => {
  it("posts 5/10 blinds, gives SB/BTN first preflop action and BB first postflop action", () => {
    let s = createHoldemState("seed=42;hands=3");
    expect(s.handNumber).toBe(1);
    expect(s.button).toBe("p1");
    expect(s.currentPlayer).toBe("p1");
    expect(s.stacks).toEqual({ p1: START_STACK - SMALL_BLIND, p2: START_STACK - BIG_BLIND });
    expect(s.pot).toBe(SMALL_BLIND + BIG_BLIND);
    expect(holdemLegalMoves(s)).toEqual(expect.arrayContaining(["fold", "call", "raise 20", "raise 1000"]));
    expect(parseHoldemMove(s, "check")).toHaveProperty("error");

    // Preflop limp: p1 calls -> p2 still gets BB option.
    s = applyHoldemMove(s, "call");
    expect(s.street).toBe("preflop");
    expect(s.currentPlayer).toBe("p2");
    expect(parseHoldemMove(s, "fold")).toHaveProperty("error"); // free check

    // BB checks -> flop dealt, BB (p2) acts first postflop!
    s = applyHoldemMove(s, "check");
    expect(s.street).toBe("flop");
    expect(s.board).toHaveLength(3);
    expect(s.currentPlayer).toBe("p2");
    expect(s.pot).toBe(20);

    // Custom bet amount (bet 37) and custom raise (raise to 90), then call -> turn.
    s = applyHoldemMove(s, "bet 37");
    expect(parseHoldemMove(s, "raise 60")).toHaveProperty("error"); // min raise-to is 74 (37 + 37)
    s = applyHoldemMove(s, "raise to 90");
    expect(s.currentBet).toBe(90);
    s = applyHoldemMove(s, "call");
    expect(s.street).toBe("turn");
    expect(s.board).toHaveLength(4);
    expect(s.pot).toBe(200);
    expect(s.currentPlayer).toBe("p2");
  });

  it("lets the big blind raise a limp, and go all-in", () => {
    const limped = applyHoldemMove(createHoldemState("seed=42;hands=1"), "call");
    expect(holdemLegalMoves(limped)).toEqual(["check", "raise 20", "raise 30", "raise 1000"]);
    for (const move of holdemLegalMoves(limped)) expect(parseHoldemMove(limped, move)).not.toHaveProperty("error");
    expect(parseHoldemMove(limped, "all-in")).toMatchObject({ san: "raise 1000" });
    const raised = applyHoldemMove(limped, "raise 30");
    expect(raised).toMatchObject({ street: "preflop", currentPlayer: "p1", currentBet: 30 });
  });

  it("house bots raise a limp from the big blind", () => {
    for (const bot of ["search-engine", "strong-engine"] as const) {
      const moves = Array.from({ length: 40 }, (_, i) => {
        const limped = applyHoldemMove(createHoldemState(`seed=${i + 1};hands=1`), "call");
        const { notation } = HOLDEM_HOUSE_BOTS[bot].create(seededRng(i + 1))(limped);
        expect(parseHoldemMove(limped, notation)).not.toHaveProperty("error");
        return notation;
      });
      expect(moves.some((m) => m.startsWith("raise "))).toBe(true);
    }
  });

  it("folds immediately without showdown, rotates the button, and finishes after maxHands", () => {
    let s = createHoldemState("seed=7;hands=2");
    // Hand 1: p1 (BTN/SB) folds -> p2 wins 15 chips; Hand 2 starts with p2 on BTN/SB.
    s = applyHoldemMove(s, "fold");
    expect(s.finished).toBe(false);
    expect(s.handNumber).toBe(2);
    expect(s.button).toBe("p2");
    expect(s.currentPlayer).toBe("p2");
    expect(s.lastHand).toMatchObject({ hand: 1, winner: "p2", pot: 15, reason: "fold", showdown: null });
    expect(s.stacks.p1 + s.stacks.p2 + s.pot).toBe(START_STACK * 2);

    // Hand 2: p2 folds -> equal 1000 chips each -> match ends in draw!
    s = applyHoldemMove(s, "fold");
    expect(s.finished).toBe(true);
    expect(s.stacks).toEqual({ p1: 1000, p2: 1000 });
    expect(holdemLegalMoves(s)).toEqual([]);
    expect(holdemProtocol.checkCompletion(s, [])).toMatchObject({
      complete: true,
      result: { outcome: "draw", reason: "equal chip count, 1000 each" },
    });
  });

  it("handles all-in runouts and preserves total chips (2000) across uneven stacks", () => {
    let s = createHoldemState("seed=11;hands=5");
    // Hand 1: p1 goes all-in, p2 calls -> immediate 5-card showdown; someone busts (2000 to 0) or split pot.
    s = applyHoldemMove(s, "all-in");
    expect(s.stacks.p1).toBe(0);
    s = applyHoldemMove(s, "call");
    expect(s.stacks.p1 + s.stacks.p2 + s.pot).toBe(START_STACK * 2);
    expect(s.lastHand?.showdown?.board).toHaveLength(5);
    if (s.lastHand?.winner) {
      expect(s.finished).toBe(true);
      expect(holdemProtocol.checkCompletion(s, [])).toMatchObject({
        complete: true,
        result: { outcome: "win", winnerId: s.lastHand.winner, reason: "chip count, 2000 to 0" },
      });
    }
  });

  it("replays every hand identically from the same seed or startPosition JSON", () => {
    const s1 = createHoldemState("seed=99;hands=3");
    const pos = holdemPosition(s1);
    const s2 = createHoldemState(pos);
    expect(s2.hole).toEqual(s1.hole);
    expect(s2.deckBoard).toEqual(s1.deckBoard);
    const moves = ["call", "check", "check", "check", "check", "check", "check", "check"];
    const end1 = moves.reduce((st: HoldemState, m) => applyHoldemMove(st, m), s1);
    const end2 = moves.reduce((st: HoldemState, m) => applyHoldemMove(st, m), s2);
    expect(holdemPosition(end1)).toBe(holdemPosition(end2));
  });

  it("refuses bad start specs, wrong player and moves after match end", () => {
    expect(() => createHoldemState("not-a-seed")).toThrow(/Bad Hold'em/);
    expect(() => createHoldemState("seed=0")).toThrow(/Bad Hold'em/);
    const s = createHoldemState("seed=1;hands=1");
    expect(holdemProtocol.validateMove(s, { notation: "call" }, "p2")).toMatchObject({ legal: false, violations: ["WRONG_PLAYER"] });
    const over = applyHoldemMove(s, "fold");
    expect(holdemProtocol.validateMove(over, { notation: "call" }, "p1")).toMatchObject({ legal: false, violations: ["GAME_OVER"] });
  });
});

describe("per-seat hidden-information view & zero-cheat bots", () => {
  it("hides opponent hole cards and match seed from each seat while revealing them in spectator view", () => {
    const s = createHoldemState("seed=12345;hands=5");
    const p1Pos = JSON.parse(holdemPosition(s, "p1"));
    const p2Pos = JSON.parse(holdemPosition(s, "p2"));
    const specPos = JSON.parse(holdemPosition(s));

    expect(p1Pos.seed).toBeUndefined();
    expect(p2Pos.seed).toBeUndefined();
    expect(specPos.seed).toBe(12345);
    expect(p1Pos.hole.p1).toEqual(s.hole.p1);
    expect(p1Pos.hole.p2).toEqual(["??", "??"]);
    expect(p2Pos.hole.p2).toEqual(s.hole.p2);
    expect(p2Pos.hole.p1).toEqual(["??", "??"]);

    expect(holdemBoardText(s, "p1")).toContain(s.hole.p1.join(" "));
    expect(holdemBoardText(s, "p1")).toContain("?? ??");
    expect(holdemBoardText(s, "p1")).not.toContain(s.hole.p2.join(" "));

    const p1Extra = holdemExtraView(s, "p1");
    expect(p1Extra.yourCards).toEqual(s.hole.p1);
    expect(p1Extra.holeCards).toBeUndefined();
  });

  it("house bots never peek at opponent hole cards or undealt board cards", () => {
    const base = createHoldemState("seed=77;hands=5");
    const alt: HoldemState = {
      ...base,
      seed: 999999,
      hole: { p1: base.hole.p1, p2: ["2c", "7d"] } as HoldemState["hole"],
      deckBoard: ["Ac", "Kc", "Qc", "Jc", "Tc"],
    };
    for (const bot of Object.values(HOLDEM_HOUSE_BOTS)) {
      expect(bot.create(seededRng(9))(base)).toEqual(bot.create(seededRng(9))(alt));
    }
  });
});

describe("arena", () => {
  it("plays a code bot against Tight-Aggressive to completion", async () => {
    const { match } = createMatch({
      game: "holdem",
      p1: { kind: "code", name: "Caller", code: 'export default (s) => s.legalMoves.includes("call") ? "call" : "check"' },
      p2: { kind: "house", bot: "search-engine" },
      startPosition: "seed=5;hands=4",
      turnTimeoutMs: 5000,
    });
    expect(match).toMatchObject({ game: "holdem", players: { p1: { name: "Caller" }, p2: { name: "Tight-Aggressive" } } });
    const end = await finished(match.id);
    expect(end).toMatchObject({ status: "completed", result: { reason: expect.stringMatching(/chip count/) } });
  }, 30_000);

  it("enforces hidden hole cards between two external agents and reveals them on finish", async () => {
    const { match, tokens } = createMatch({
      game: "holdem",
      p1: { kind: "external", name: "Alice" },
      p2: { kind: "external", name: "Bob" },
      startPosition: "seed=19;hands=1",
    });

    const p1View = await waitForTurn(match.id, tokens.p1, 2000);
    const p1Pos = JSON.parse(p1View.position);
    expect(p1Pos.seed).toBeUndefined();
    expect(p1Pos.hole.p2).toEqual(["??", "??"]);
    expect(submitMove(match.id, tokens.p1, "call")).toEqual({ san: "call" });

    const p2View = await waitForTurn(match.id, tokens.p2, 2000);
    const p2Pos = JSON.parse(p2View.position);
    expect(p2Pos.seed).toBeUndefined();
    expect(p2Pos.hole.p1).toEqual(["??", "??"]);

    const finalView = resign(match.id, tokens.p2);
    expect(finalView.status).toBe("finished");
    const finalPos = JSON.parse(finalView.position);
    expect(finalPos.seed).toBe(19);
    expect(finalPos.hole.p1).toEqual(p1Pos.hole.p1);
    expect(finalPos.hole.p2).toEqual(p2Pos.hole.p2);
    expect(() => submitMove(match.id, tokens.p1, "check")).toThrow(ArenaError);
  });

  it("asks for p1 and p2 seats", () => {
    expect(() => createMatch({ game: "holdem", white: { kind: "external" }, black: { kind: "external" } })).toThrow(/p1 and p2/);
  });
});
