/**
 * @jest-environment node
 *
 * Match downloads: each format's content, escaping of player names, and the route's refusals.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Chess } from "chess";
import { GET } from "@/app/api/matches/[id]/export/route";
import { DEMO_REPLAYS } from "@/lib/demo-replay";
import { formatsFor } from "@/lib/export-formats";
import { createMatch, getMatch, resign, submitMove, waitForTurn, type MatchSummary } from "../arena";
import { exportMatch } from "../export";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arena-export-"));
  mkdirSync(join(dir, "matches"));
  process.env.ARENA_DATA_DIR = dir;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const base = { createdAt: "2026-12-28T10:00:00.000Z", finishedAt: "2026-12-28T10:01:00.000Z", status: "completed" as const, turnTimeoutMs: 120000 };
const ttt: MatchSummary = {
  ...base, id: "ttt1", game: "tictactoe", toMove: "x", position: "XO.XO..O.", startPosition: ".........",
  players: { x: { name: '=cmd|"x", [a](b)', kind: "external" }, o: { name: "Minimax", kind: "house" } },
  moves: ["a3", "b3", "a2", "b2", "c2", "b1"].map((san, i) => ({ san, ...(i ? { ms: 1500 } : {}) })),
  result: { outcome: "win", winner: "o", reason: "three in a row" },
};
const chess: MatchSummary = {
  ...base, id: "chess1", game: "chess", toMove: "white", position: "", startPosition: new Chess().fen(),
  players: { white: { name: 'A "quoted" \\ name', kind: "external" }, black: { name: "B", kind: "house" } },
  moves: ["f3", "e5", "g4", "Qh4#"].map((san) => ({ san })),
  result: { outcome: "win", winner: "black", reason: "checkmate" },
};
const go: MatchSummary = {
  ...base, id: "go1", game: "go", toMove: "black", position: ".".repeat(81), startPosition: ".".repeat(81),
  players: { black: { name: "A]\\", kind: "external" }, white: { name: "B", kind: "house" } },
  moves: ["a9", "j1", "pass"].map((san) => ({ san })),
  result: { outcome: "win", winner: "white", reason: "resignation" },
};

describe("exportMatch", () => {
  it("writes CSV with the seat, the time and no live formula", () => {
    const lines = exportMatch(ttt, "csv").split("\r\n");
    expect(lines[0]).toBe("ply,seat,player,move,seconds");
    expect(lines[1]).toBe(`1,x,"'=cmd|""x"", [a](b)",a3,`);
    expect(lines[2]).toBe("2,o,Minimax,b3,1.50");
  });
  it("writes Markdown with the result, the board and escaped names", () => {
    const md = exportMatch(ttt, "md");
    expect(md).toContain("**Minimax wins by three in a row** after 6 plies.");
    expect(md).toContain('=cmd\\|"x", \\[a\\](b)');
    expect(md).toContain("| 6 | o | b1 | 1.50 |");
  });
  it("writes PGN that chess software reads back", () => {
    const pgn = exportMatch(chess, "pgn");
    const read = new Chess();
    read.loadPgn(pgn);
    expect(read.history()).toEqual(["f3", "e5", "g4", "Qh4#"]);
    expect(pgn).toContain(`[White "A 'quoted' / name"]`);
    expect(pgn).toContain('[Result "0-1"]');
  });
  it("writes SGF with SGF's own coordinates", () => {
    const sgf = exportMatch(go, "sgf");
    expect(sgf).toContain(";B[aa];W[ii];B[])");
    expect(sgf).toContain("PB[A\\]\\\\]");
    expect(sgf).toContain("RE[W+R]");
  });
  it.each(DEMO_REPLAYS.map((m) => [m.id, m] as const))("exports %s in every format its game has", (_id, demo) => {
    const m = { ...ttt, ...demo, players: Object.fromEntries(Object.entries(demo.players).map(([k, p]) => [k, { name: p.name, kind: "house" }])), stats: undefined } as unknown as MatchSummary;
    for (const f of formatsFor(m.game)) expect(exportMatch(m, f.id).length).toBeGreaterThan(50);
    expect(exportMatch(m, "csv").trimEnd().split("\r\n")).toHaveLength(m.moves.length + 1);
  });
});

describe("GET /api/matches/:id/export", () => {
  const get = (id: string, format: string) => GET(new Request(`http://localhost:9002/api/matches/${id}/export?format=${format}`), { params: Promise.resolve({ id }) });

  it("sends a finished match as an attachment", async () => {
    writeFileSync(join(dir, "matches", "ttt1.json"), JSON.stringify(ttt));
    const res = await get("ttt1", "csv");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="tictactoe-ttt1.csv"');
    expect(await (await get("ttt1", "json")).json()).toEqual(ttt);
  });
  it("refuses a format the game doesn't have, an unknown match and a live one", async () => {
    expect(await (await get("ttt1", "pgn")).json()).toMatchObject({ code: "UNKNOWN_FORMAT" });
    expect((await get("nope", "md")).status).toBe(404);
    const { match, tokens } = createMatch({ game: "tictactoe", x: { kind: "external", name: "A" }, o: { kind: "house", bot: "random-mover" } } as never);
    const live = await get(match.id, "md");
    expect(live.status).toBe(409);
    expect(await live.json()).toMatchObject({ code: "MATCH_NOT_FINISHED" });
    await waitForTurn(match.id, tokens.x!, 1000);
    submitMove(match.id, tokens.x!, "b2");
    await waitForTurn(match.id, tokens.x!, 1000);
    expect(getMatch(match.id)!.moves[0]).toEqual({ san: "b2", ms: expect.any(Number) });
    resign(match.id, tokens.x!); // or its clock keeps jest open
  });
});
