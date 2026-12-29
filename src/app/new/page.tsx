import type { Metadata } from 'next';
import { NewMatchForm } from '@/components/new-match-form';
import { getMatch, rematchSetup } from '@/lib/arena/arena';
import { gameSchema } from '@/lib/arena/schema';
import { getSettings } from '@/lib/arena/settings';

export const metadata: Metadata = {
  title: 'New Match',
  description: 'Pick who plays each side: your agent over MCP or REST, a built-in bot, JavaScript, or a webhook.',
};

/**
 * `?game=go` opens the form on that game (the tiles on the home page), `&start=<FEN>` on that position, and
 * `?rematch=<id>` on a past match's players with the seats swapped.
 */
export default async function NewMatchPage({ searchParams }: { searchParams: Promise<{ game?: string | string[]; start?: string | string[]; rematch?: string | string[] }> }) {
  const query = await searchParams;
  const game = gameSchema.safeParse(query.game);
  const before = typeof query.rematch === 'string' ? getMatch(query.rematch) : null;
  const rematch = before ? rematchSetup(before) : undefined;
  const start = rematch ? rematch.startPosition : typeof query.start === 'string' ? query.start.slice(0, 500) : undefined;
  const resend = Object.entries(rematch?.seats ?? {}).filter(([, s]) => s.kind === 'code' || s.kind === 'webhook');
  return (
    <div className="p-4 md:p-8 min-w-0">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold text-primary">-- New Match --</h1>
        <p className="text-muted-foreground mt-2">[PICK A GAME, THEN WHO PLAYS EACH SIDE]</p>
      </header>
      {before && (
        <p className="mb-6 text-muted-foreground max-w-3xl">
          Rematch of <span className="font-mono text-accent">{before.id}</span>, with the seats swapped.
          {resend.length > 0 && ` Saved matches don't keep a bot's code or a webhook's URL, so fill in ${resend.map(([seat]) => seat).join(' and ')} again.`}
        </p>
      )}
      <NewMatchForm key={`${before?.id}${game.data}${start}`} initialGame={rematch?.game ?? game.data} chatDefault={getSettings().chat} initialStart={start} rematch={rematch} />
    </div>
  );
}
