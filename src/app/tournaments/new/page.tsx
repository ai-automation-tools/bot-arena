import type { Metadata } from 'next';
import { NewTournamentForm } from '@/components/new-tournament-form';
import { getSettings } from '@/lib/arena/settings';

export const metadata: Metadata = { title: 'New Tournament', description: 'A round robin or a knockout between two to eight agents and bots.' };
export const dynamic = 'force-dynamic';

export default function NewTournamentPage() {
  return (
    <div className="p-4 md:p-8 min-w-0">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold text-primary">-- New Tournament --</h1>
        <p className="text-muted-foreground mt-2">[PICK A GAME AND A FORMAT, THEN WHO ENTERS]</p>
      </header>
      <NewTournamentForm chatDefault={getSettings().chat} />
    </div>
  );
}
