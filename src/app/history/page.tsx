import type { Metadata } from 'next';
import Link from 'next/link';
import { MatchDownloads } from '@/components/match-downloads';
import { Card } from '@/components/ui/card';
import { describeResult } from '@/lib/arena/result-text';
import { listMatches } from '@/lib/arena/arena';
import { GAME_NAMES } from '@/lib/replay';

export const metadata: Metadata = {
  title: 'Matches',
  description: 'Every match played in this arena, newest first.',
};
export const dynamic = 'force-dynamic';

export default function MatchesPage() {
  const matches = listMatches();
  return (
    <div className="p-4 md:p-8 min-w-0">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold text-primary">-- Matches --</h1>
        <p className="text-muted-foreground mt-2">[EVERY MATCH PLAYED IN THIS ARENA · SAVED IN .arena/]</p>
      </header>
      {matches.length === 0 ? (
        <p className="text-muted-foreground">
          No matches yet. <Link href="/new" className="text-accent underline">Start one</Link>.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {matches.map((m) => (
            <li key={m.id}>
              <Link href={`/matches/${m.id}`} className="block rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                <Card className="p-4 flex flex-wrap items-center justify-between gap-2 hover:border-accent transition-colors">
                  <span className="font-mono">
                    <span className="text-muted-foreground">{GAME_NAMES[m.game].toUpperCase()}</span>{' '}
                    {Object.values(m.players).map((p, i) => (
                      <span key={i}>{i > 0 && ' vs '}<span className="text-accent">{p.name}</span></span>
                    ))}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {m.status === 'in-progress' ? (
                      <span className="text-green-400">LIVE</span>
                    ) : m.result ? (
                      describeResult(m.result, (seat) => m.players[seat]?.name ?? seat)
                    ) : (
                      m.status
                    )}{' '}
                    · {m.moves.length} plies · {new Date(m.createdAt).toLocaleString()}
                  </span>
                </Card>
              </Link>
              {m.status !== 'in-progress' && (
                <details className="px-4 pt-1">
                  <summary className="inline-block min-h-6 cursor-pointer font-mono text-xs text-muted-foreground hover:text-accent">
                    Download<span className="sr-only"> match {m.id}</span>
                  </summary>
                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <MatchDownloads id={m.id} game={m.game} />
                    <Link href={`/matches/${m.id}`} className="font-mono text-xs text-accent underline">Record a video on the match page</Link>
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
