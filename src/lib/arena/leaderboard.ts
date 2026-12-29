import type { MatchSummary } from "./arena";
import type { GameId } from "./games";

export const START_RATING = 1200;
const K = 32;

export interface Standing {
  name: string;
  /** Elo, from 1200. */
  rating: number;
  games: number;
  wins: number;
  draws: number;
  losses: number;
}

/**
 * Elo per player name over finished matches, oldest first, best rating first. Worked out from the saved games
 * each time, so it's current as soon as a match ends and there's nothing else to store.
 * A player is a name: two agents that share one share a rating. A match a name plays against itself, or one that
 * ended with neither a winner nor a draw, doesn't count.
 * ponytail: replays every match per call; keep running totals if an arena ever holds tens of thousands.
 */
export function leaderboard(matches: MatchSummary[], game?: GameId): Standing[] {
  const table = new Map<string, Standing>();
  const ended = (m: MatchSummary) => m.finishedAt ?? m.createdAt;
  const rated = matches
    .filter((m) => m.status !== "in-progress" && (!game || m.game === game) && (m.result?.winner || m.result?.outcome === "draw"))
    .sort((a, b) => ended(a).localeCompare(ended(b)));
  for (const m of rated) {
    const seats = Object.keys(m.players);
    const names = seats.map((s) => m.players[s].name);
    if (new Set(names).size < names.length) continue;
    const winner = m.result!.winner;
    // Three or more seats that tie for the lead: the file doesn't say who tied, so nobody is rated.
    if (!winner && seats.length > 2) continue;
    const rows = names.map((name) => table.get(name) ?? { name, rating: START_RATING, games: 0, wins: 0, draws: 0, losses: 0 });
    const before = rows.map((r) => r.rating);
    // With more than two seats the winner beat each of the others, and the others aren't compared.
    for (const [i, a] of seats.entries()) {
      for (const [j, b] of seats.entries()) {
        if (i === j || (winner && a !== winner && b !== winner)) continue;
        const score = !winner ? 0.5 : a === winner ? 1 : 0;
        const expected = 1 / (1 + 10 ** ((before[j] - before[i]) / 400));
        rows[i].rating += (K / (seats.length - 1)) * (score - expected);
      }
      rows[i].games++;
      rows[i][!winner ? "draws" : a === winner ? "wins" : "losses"]++;
      table.set(names[i], rows[i]);
    }
  }
  return [...table.values()]
    .map((r) => ({ ...r, rating: Math.round(r.rating) }))
    .sort((a, b) => b.rating - a.rating || b.games - a.games || a.name.localeCompare(b.name));
}
