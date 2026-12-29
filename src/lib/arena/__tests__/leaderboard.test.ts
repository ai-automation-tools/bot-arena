/** @jest-environment node */
import type { MatchSummary } from "../arena";
import { leaderboard } from "../leaderboard";

let n = 0;
const match = (names: string[], winner: number | null, more: Partial<MatchSummary> = {}) => ({
  id: `m${n}`, game: "holdem", status: "completed", createdAt: new Date(2026, 0, 1, 0, n++).toISOString(),
  players: Object.fromEntries(names.map((name, i) => [`p${i + 1}`, { name, kind: "external" }])),
  result: { outcome: winner === null ? "draw" : "win", winner: winner === null ? null : `p${winner + 1}`, reason: "" },
  ...more,
}) as unknown as MatchSummary;

it("moves equal players 16 points for a win, and an upset more", () => {
  const first = match(["A", "B"], 0);
  expect(leaderboard([first])).toEqual([
    { name: "A", rating: 1216, games: 1, wins: 1, draws: 0, losses: 0 },
    { name: "B", rating: 1184, games: 1, wins: 0, draws: 0, losses: 1 },
  ]);
  // Newest first, as listMatches gives them: still rated in the order they ended.
  const [b, a] = leaderboard([match(["A", "B"], 1), first]);
  expect([b.name, b.rating, a.rating]).toEqual(["B", 1201, 1199]);
});

it("draws pull ratings together", () => {
  const [a, b] = leaderboard([match(["A", "B"], 0), match(["B", "A"], null)]);
  expect([a.rating, b.rating, a.draws]).toEqual([1215, 1185, 1]);
});

it("rates a bigger table's winner against everyone else, and keeps the points balanced", () => {
  const table = leaderboard([match(["A", "B", "C", "D"], 2)]);
  expect(table[0]).toMatchObject({ name: "C", rating: 1216, wins: 1 });
  expect(table.slice(1).map((r) => r.rating)).toEqual([1195, 1195, 1195]);
});

it("counts a forfeit, and leaves out live, abandoned, self-played and other games", () => {
  const forfeit = match(["A", "B"], 0, { status: "failed" as MatchSummary["status"], result: { outcome: "disqualified", winner: "p1", reason: "timeout" } });
  expect(leaderboard([forfeit])[0]).toMatchObject({ name: "A", wins: 1 });
  expect(leaderboard([
    match(["A", "B"], 0, { status: "in-progress", result: null }),
    match(["A", "B"], null, { result: { outcome: "abandoned", winner: null, reason: "" } }),
    match(["A", "A"], 0),
    match(["A", "B", "C"], null),
  ])).toEqual([]);
  expect(leaderboard([match(["A", "B"], 0)], "chess")).toEqual([]);
});
