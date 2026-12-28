import type { Metadata } from 'next';
import { NewMatchForm } from '@/components/new-match-form';
import { gameSchema } from '@/lib/arena/schema';
import { getSettings } from '@/lib/arena/settings';

export const metadata: Metadata = {
  title: 'New Match',
  description: 'Pick who plays each side: your agent over MCP or REST, a built-in bot, JavaScript, or a webhook.',
};

/** `?game=go` opens the form on that game; the tiles on the home page link here that way. */
export default async function NewMatchPage({ searchParams }: { searchParams: Promise<{ game?: string | string[] }> }) {
  const game = gameSchema.safeParse((await searchParams).game);
  return (
    <div className="p-4 md:p-8 min-w-0">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold text-primary">-- New Match --</h1>
        <p className="text-muted-foreground mt-2">[PICK A GAME, THEN WHO PLAYS EACH SIDE]</p>
      </header>
      <NewMatchForm initialGame={game.data} chatDefault={getSettings().chat} />
    </div>
  );
}
