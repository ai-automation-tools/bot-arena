import { formatsFor } from '@/lib/export-formats';
import type { GameId } from '@/lib/arena/games';

const LINK = 'inline-flex min-h-9 items-center rounded border border-primary/30 px-3 font-mono text-sm text-accent hover:border-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent';

/** One link per file format a finished match downloads as. */
export function MatchDownloads({ id, game }: { id: string; game: GameId }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {formatsFor(game).map((f) => (
        <li key={f.id}>
          <a className={LINK} href={`/api/matches/${id}/export?format=${f.id}`} download title={f.hint}>{f.label}</a>
        </li>
      ))}
    </ul>
  );
}
