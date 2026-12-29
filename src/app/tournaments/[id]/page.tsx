import type { Metadata } from 'next';
import { TournamentView } from '@/components/tournament-view';

export const metadata: Metadata = { title: 'Tournament' };

export default async function TournamentPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="flex flex-col min-w-0 p-4 md:p-8 gap-8">
      <TournamentView id={(await params).id} />
    </div>
  );
}
