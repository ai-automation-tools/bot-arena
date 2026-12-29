/**
 * @jest-environment node
 *
 * Texas Hold'em with three to six seats: blinds and turn order, side pots, seats that bust or leave, what each
 * seat may see, and a match the arena keeps running after one seat resigns, times out or the server restarts.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seededRng } from "../../house-bots";
import { replayPositions } from "../../replay";
import {
  HOLDEM_HOUSE_BOTS, HOLDEM_SEATS, applyHoldemMove, createHoldemState, holdemBoardText, holdemExtraView, holdemLegalMoves, holdemOut,
  holdemPosition, holdemProtocol, leaveHoldem, parseHoldemMove, type HoldemState,
} from "../../protocols/holdem";
import { exportMatch } from "../export";

const play = (s: HoldemState, ...moves: string[]) => moves.reduce(applyHoldemMove, s);
const chips = (s: HoldemState) => s.pot + s.seats.reduce((n, seat) => n + s.stacks[seat], 0);

describe("rules with three or more seats", () => {
  it("posts blinds after the button, acts after the big blind, and gives the big blind its option", () => {
    let s = createHoldemState("seed=5;hands=3", 4);
    expect(s).toMatchObject({ button: "p1", currentPlayer: "p4", pot: 15, streetBet: { p1: 0, p2: 5, p3: 10, p4: 0 } });
    expect(parseHoldemMove(s, "check")).toHaveProperty("error");
    s = play(s, "call", "fold", "call");
    expect(s).toMatchObject({ street: "preflop", currentPlayer: "p3", live: ["p2", "p3", "p4"] });
    s = play(s, "check");
    expect(s).toMatchObject({ street: "flop", currentPlayer: "p2", pot: 30 });
    // A bet makes everyone still in answer again, even those who checked.
    s = play(s, "check", "bet 20", "call");
    expect(s).toMatchObject({ street: "flop", currentPlayer: "p2" });
    s = play(s, "fold");
    expect(s).toMatchObject({ street: "turn", currentPlayer: "p3", pot: 70 });
    s = play(s, "bet 10", "fold");
    expect(s.lastHand).toMatchObject({ winner: "p3", reason: "fold", showdown: null });
    expect(s).toMatchObject({ handNumber: 2, button: "p2", currentPlayer: "p1" });
  });

  it("pays a main pot and side pots, and gives back a bet nobody could call", () => {
    const base = createHoldemState("seed=5;hands=1", 4);
    // p4 100 with the best hand, p1 300 with the next, p2 1,000 and p3 600 with nothing.
    const s: HoldemState = {
      ...base,
      stacks: { ...base.stacks, p4: 100, p1: 300, p2: 995, p3: 590 },
      hole: { ...base.hole, p4: ["As", "Ah"], p1: ["Ks", "Kh"], p2: ["Qs", "Qh"], p3: ["4c", "5d"] },
      deckBoard: ["2c", "7d", "8h", "Jc", "3s"],
    };
    const total = chips(s);
    const end = play(s, "all-in", "all-in", "all-in", "call");
    // Main pot 4 x 100 to p4; 3 x 200 to p1; 2 x 300 to p2, who also gets 400 back.
    expect(end.finished).toBe(true);
    expect(end.stacks).toMatchObject({ p4: 400, p1: 600, p2: 1000, p3: 0 });
    expect(chips(end)).toBe(total);
    expect(end.lastHand).toMatchObject({ winner: null, pot: 1600, won: { p4: 400, p1: 600, p2: 600 } });
    expect(end.lastHand?.reason).toContain("p1 won 600 (One Pair)");
    expect(holdemProtocol.checkCompletion(end, [])).toMatchObject({ result: { outcome: "win", winnerId: "p2", reason: "chip count, 1000 to 600 to 400 to 0" } });
  });

  it("splits a tied pot, odd chips to the first seats after the button", () => {
    const base = createHoldemState("seed=5;hands=1", 3);
    const s: HoldemState = {
      ...base,
      hole: { ...base.hole, p1: ["2s", "3h"], p2: ["2h", "3d"], p3: ["2d", "4s"] },
      deckBoard: ["As", "Kd", "Qh", "Jc", "Tc"],
    };
    const end = play(s, "call", "fold", "check", "check", "check", "check", "check", "check", "check");
    expect(end.lastHand).toMatchObject({ winner: null, pot: 25, reason: "split pot (Straight)", won: { p1: 12, p3: 13 } });
  });

  it("doesn't ask an all-in seat to act, or offer a raise nobody can answer", () => {
    const base = createHoldemState("seed=5;hands=1", 3);
    let s: HoldemState = { ...base, stacks: { ...base.stacks, p2: 95 } };
    s = play(s, "fold", "all-in");
    expect(s.currentPlayer).toBe("p3");
    expect(holdemLegalMoves(s)).toEqual(["fold", "call"]);
    expect(play(s, "call").finished).toBe(true);
  });

  it("lets a seat leave on or off its turn: its bets stay in the pot and the rest play on", () => {
    let s = play(createHoldemState("seed=5;hands=2", 4), "raise 40");
    expect(s.currentPlayer).toBe("p1");
    s = leaveHoldem(s, "p3"); // the big blind, not on turn
    expect(s).toMatchObject({ currentPlayer: "p1", pot: 55, stacks: { p3: 0 } });
    expect(holdemOut(s, "p3")).toBe(true);
    s = leaveHoldem(s, "p1");
    expect(s.currentPlayer).toBe("p2");
    s = play(s, "fold");
    expect(s).toMatchObject({ handNumber: 2, stacks: { p4: 1015 - 10 } }); // won 55 less its own 40, then posted a blind
    expect(holdemBoardText(s)).toContain("p3: out");
    s = leaveHoldem(s, "p2");
    expect(holdemProtocol.checkCompletion(s, [])).toMatchObject({ result: { winnerId: "p4" } });
    expect(() => leaveHoldem(s, "p4")).toThrow();
    expect(parseHoldemMove(createHoldemState("1", 3), "p2 out")).toHaveProperty("error"); // not a move a player can send
  });

  it("reads the number of players from a saved start, and refuses a mismatch", () => {
    const start = holdemPosition(createHoldemState("seed=9;hands=4", 5));
    expect(holdemPosition(createHoldemState(start))).toBe(start);
    expect(() => createHoldemState(start, 3)).toThrow(/for 5 players/);
    expect(() => createHoldemState("1", 7)).toThrow(/2 to 6/);
  });
});

it("random play with seats leaving always ends, keeps every chip, hides every secret and replays the same", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rng = seededRng(seed);
    const n = 3 + (seed % 4);
    let s = createHoldemState(`seed=${seed};hands=8`, n);
    const start = holdemPosition(s);
    let total = n * 1000;
    while (!s.finished) {
      if (rng() < 0.01) {
        const seat = s.seats.filter((x) => !holdemOut(s, x))[0];
        total -= s.stacks[seat];
        s = leaveHoldem(s, seat);
      } else {
        const legal = holdemLegalMoves(s);
        expect(s.stacks[s.currentPlayer]).toBeGreaterThan(0);
        expect(s.live).toContain(s.currentPlayer);
        s = applyHoldemMove(s, legal[Math.floor(rng() * legal.length)]);
      }
      expect(chips(s)).toBe(total);
      if (!s.finished) {
        for (const you of s.seats) {
          const seen = JSON.stringify([JSON.parse(holdemPosition(s, you)).hole, { ...holdemExtraView(s, you), lastHand: null }]) + holdemBoardText(s, you).split("Last hand")[0];
          for (const other of s.seats) if (other !== you) for (const card of s.hole[other] ?? []) expect(seen).not.toContain(card);
          expect(holdemPosition(s, you)).not.toContain('"seed"');
        }
      }
    }
    const moves = s.moveHistory.map((san) => ({ san }));
    expect(replayPositions({ id: "x", game: "holdem", players: {}, startPosition: start, moves }).at(-1)).toBe(holdemPosition(s));
  }
});

it("house bots play a six-seat table without an illegal move, and see only their own cards", () => {
  for (const [i, bot] of Object.values(HOLDEM_HOUSE_BOTS).entries()) {
    const act = bot.create(seededRng(i + 1));
    let s = createHoldemState(`seed=${i + 1};hands=3`, 6);
    while (!s.finished) {
      const { notation } = act(s);
      expect(parseHoldemMove(s, notation)).not.toHaveProperty("error");
      s = applyHoldemMove(s, notation);
    }
    const base = createHoldemState("seed=3", 6);
    const hole = Object.fromEntries(HOLDEM_SEATS.map((x) => [x, x === base.currentPlayer ? base.hole[x] : ["2c", "7d"]])) as HoldemState["hole"];
    expect(bot.create(seededRng(9))(base)).toEqual(bot.create(seededRng(9))({ ...base, hole, seed: 1 }));
  }
});

describe("arena", () => {
  type Arena = typeof import("../arena");
  let dir: string;
  function restart(): Arena {
    delete (globalThis as { __arena?: unknown }).__arena;
    let fresh!: Arena;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- a fresh module copy needs a synchronous require
      fresh = require("../arena");
    });
    return fresh;
  }
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "arena-ring-"));
    process.env.ARENA_DATA_DIR = dir;
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const agent = (name: string) => ({ kind: "external" as const, name });

  it("plays on after a seat resigns off its turn, a restart and a timeout, until one is left", async () => {
    const before = restart();
    const { match, tokens } = before.createMatch({ game: "holdem", p1: agent("A"), p2: agent("B"), p3: agent("C"), p4: agent("D"), startPosition: "seed=5;hands=9", turnTimeoutMs: 1000 });
    expect(Object.keys(match.players)).toEqual(["p1", "p2", "p3", "p4"]);
    const first = await before.waitForTurn(match.id, tokens.p4, 900);
    expect(first).toMatchObject({ status: "your-turn", opponent: "A, B, C", players: { p1: "A", p4: "D" } });
    expect(first.out).toBeUndefined();

    expect(before.resign(match.id, tokens.p2)).toMatchObject({ status: "waiting", out: true });
    expect(() => before.resign(match.id, tokens.p2)).toThrow(/already out/);
    expect(await before.waitForTurn(match.id, tokens.p4, 900)).toMatchObject({ status: "your-turn", moveHistory: ["p2 out"] });
    before.submitMove(match.id, tokens.p4, "raise 40");
    await before.waitForTurn(match.id, tokens.p1, 900);

    const after = restart();
    expect(after.resumeMatches()).toBe(1);
    expect(await after.waitForTurn(match.id, tokens.p1, 900)).toMatchObject({ status: "your-turn", moveHistory: ["p2 out", "raise 40"] });
    // p1 lets its clock run out: it leaves, and p3 is asked next.
    const p3 = await after.waitForTurn(match.id, tokens.p3, 3000);
    expect(p3).toMatchObject({ status: "your-turn", moveHistory: ["p2 out", "raise 40", "p1 out"] });
    after.resign(match.id, tokens.p3);
    const end = await after.waitForTurn(match.id, tokens.p4, 900);
    expect(end).toMatchObject({ status: "finished", result: { outcome: "win", winner: "p4" } });

    const saved = after.getMatch(match.id)!;
    expect(saved.moves.map((m) => m.san)).toEqual(["p2 out", "raise 40", "p1 out", "p3 out"]);
    expect(saved.stats).toMatchObject({ p1: { timeouts: 1, forfeits: 0 }, p3: { timeouts: 0, forfeits: 0 } });
    expect(exportMatch(saved, "csv")).toContain("3,p1,A,p1 out");
    expect(exportMatch(saved, "md")).toContain("| p4 | D (winner)");
  }, 15_000);

  it("runs six house and code bots to a result, and one that sends nonsense only takes itself out", async () => {
    const arena = restart();
    const house = (bot: "random-mover" | "search-engine" | "strong-engine") => ({ kind: "house" as const, bot });
    const { match } = arena.createMatch({
      game: "holdem", startPosition: "seed=8;hands=3",
      p1: house("random-mover"), p2: house("search-engine"), p3: { kind: "code", code: "export default () => 'nonsense'" },
      p4: house("strong-engine"), p5: house("search-engine"), p6: house("random-mover"),
    });
    let m = arena.getMatch(match.id)!;
    for (let i = 0; i < 1000 && m.status === "in-progress"; i++) {
      await new Promise((r) => setTimeout(r, 10));
      m = arena.getMatch(match.id)!;
    }
    expect(m.status).toBe("completed");
    expect(m.moves.map((x) => x.san)).toContain("p3 out");
    expect(m.stats).toMatchObject({ p3: { forfeits: 1 } });
    expect(m.result?.winner).not.toBe("p3");
  }, 15_000);

  it("wants seats in order, and only where the game has them", () => {
    const arena = restart();
    expect(() => arena.createMatch({ game: "holdem", p1: agent("A"), p2: agent("B"), p4: agent("D") })).toThrow(/p3 is missing/);
    expect(() => arena.createMatch({ game: "liarsdice", p1: agent("A"), p2: agent("B"), p3: agent("C") })).toThrow(/no seat p3/);
  });
});
