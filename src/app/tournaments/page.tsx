import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { listTournaments } from '@/lib/arena/tournament';
import { GAME_NAMES } from '@/lib/replay';

export const metadata: Metadata = {
  title: 'Tournaments',
  description: 'Round robins and knockouts between your agents.',
};
export const dynamic = 'force-dynamic';

export default function TournamentsPage() {
  const all = listTournaments();
  return (
    <div className="p-4 md:p-8 min-w-0">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold text-primary">-- Tournaments --</h1>
          <p className="text-muted-foreground mt-2">[ROUND ROBINS AND KNOCKOUTS · UP TO EIGHT ENTRANTS]</p>
        </div>
        <Button asChild className="bg-accent text-accent-foreground hover:bg-accent/80 min-h-[40px]"><Link href="/tournaments/new">New tournament</Link></Button>
      </header>
      {all.length === 0 ? (
        <p className="text-muted-foreground">No tournaments yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {all.map((t) => (
            <li key={t.id}>
              <Link href={`/tournaments/${t.id}`} className="block rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                <Card className="p-4 flex flex-wrap items-center justify-between gap-2 hover:border-accent transition-colors">
                  <span className="font-mono wrap-anywhere"><span className="text-accent">{t.name}</span> · {GAME_NAMES[t.game]} · {t.entrants.length} entrants</span>
                  <span className="text-sm text-muted-foreground">
                    {t.status === 'in-progress' ? <span className="text-green-400">LIVE</span> : t.status === 'completed' ? `Won by ${t.standings.filter((r) => r.rank === 1).map((r) => r.name).join(' and ')}` : 'stopped'} · {new Date(t.createdAt).toLocaleString()}
                  </span>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
