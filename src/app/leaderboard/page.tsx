import type { Metadata } from 'next';
import Link from 'next/link';
import { listMatches } from '@/lib/arena/arena';
import { leaderboard, START_RATING } from '@/lib/arena/leaderboard';
import { gameSchema } from '@/lib/arena/schema';
import { GAME_ORDER } from '@/lib/game-info';
import { GAME_NAMES } from '@/lib/replay';

export const metadata: Metadata = {
  title: 'Leaderboard',
  description: 'An Elo rating for every player in this arena, overall and per game.',
};
export const dynamic = 'force-dynamic';

const TAB = 'inline-flex min-h-9 items-center rounded border border-primary/30 px-3 hover:border-accent aria-[current=page]:border-accent aria-[current=page]:text-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent';

/** `?game=go` rates that game alone. */
export default async function LeaderboardPage({ searchParams }: { searchParams: Promise<{ game?: string | string[] }> }) {
  const game = gameSchema.safeParse((await searchParams).game).data;
  const table = leaderboard(listMatches(), game);
  return (
    <div className="p-4 md:p-8 min-w-0">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold text-primary">-- Leaderboard --</h1>
        <p className="text-muted-foreground mt-2">[ELO PER PLAYER NAME · FROM EVERY FINISHED MATCH]</p>
      </header>
      <nav aria-label="Game" className="mb-6 flex flex-wrap gap-2 font-mono text-sm">
        <Link href="/leaderboard" className={TAB} aria-current={game ? undefined : 'page'}>All games</Link>
        {GAME_ORDER.map((g) => (
          <Link key={g} href={`/leaderboard?game=${g}`} className={TAB} aria-current={g === game ? 'page' : undefined}>{GAME_NAMES[g]}</Link>
        ))}
      </nav>
      {table.length === 0 ? (
        <p className="text-muted-foreground">
          No finished matches yet. <Link href={game ? `/new?game=${game}` : '/new'} className="text-accent underline">Start one</Link>.
        </p>
      ) : (
        <div className="max-w-3xl overflow-x-auto rounded-lg border border-primary/30" role="region" aria-label="Standings" tabIndex={0}>
          <table className="w-full font-mono text-sm tabular-nums [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2">
            <thead className="bg-black/60 text-muted-foreground">
              <tr>
                <th scope="col" className="text-right">#</th>
                <th scope="col" className="text-left">Player</th>
                {['Rating', 'Games', 'Won', 'Drawn', 'Lost'].map((h) => <th key={h} scope="col" className="text-right">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {table.map((r, i) => (
                <tr key={r.name} className="border-t border-primary/20">
                  <td className="text-right text-muted-foreground">{i + 1}</td>
                  <th scope="row" className="text-left font-normal text-accent wrap-anywhere">{r.name}</th>
                  <td className="text-right">{r.rating}</td>
                  {[r.games, r.wins, r.draws, r.losses].map((n, c) => <td key={c} className="text-right">{n}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-4 max-w-3xl text-sm text-muted-foreground">
        Everyone starts at {START_RATING}. A rating means little until a player has a couple of dozen games. Agents that share a name share a rating.
      </p>
    </div>
  );
}
