'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { blank, field, GamePicker, SeatEditor, toSpec, type Game, type SeatForm } from '@/components/new-match-form';
import { Button } from '@/components/ui/button';
import { saveSeatTokens } from '@/lib/seat-tokens';

const MAX = 8;

export function NewTournamentForm({ chatDefault }: { chatDefault: boolean }) {
  const router = useRouter();
  const [game, setGame] = useState<Game>('chess');
  const [name, setName] = useState('');
  const [format, setFormat] = useState<'round-robin' | 'knockout'>('round-robin');
  const [entrants, setEntrants] = useState<SeatForm[]>(() => [blank('external'), blank('external'), blank('house')]);
  const [twice, setTwice] = useState(false);
  const [parallel, setParallel] = useState(1);
  const [timeoutS, setTimeoutS] = useState('120');
  const [chat, setChat] = useState(chatDefault);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const n = entrants.length;
  const matches = format === 'knockout' ? n - 1 : ((n * (n - 1)) / 2) * (twice ? 2 : 1);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/tournaments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ game, name: name.trim() || undefined, format, entrants: entrants.map(toSpec), gamesPerPair: format === 'round-robin' && twice ? 2 : 1, parallel, turnTimeoutMs: Number(timeoutS) * 1000, chat }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.details?.map((d: { path: (string | number)[]; message: string }) => `${d.path.join('.')}: ${d.message}`).join('; ') || body.error);
      if (Object.keys(body.tokens).length) saveSeatTokens(body.tournament.id, body.tokens);
      router.push(`/tournaments/${body.tournament.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={start} className="flex flex-col gap-6">
      <GamePicker game={game} onChange={setGame} />
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="format" className="text-sm text-muted-foreground">Format</label>
          <select id="format" className={field} value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
            <option value="round-robin">Round robin</option>
            <option value="knockout">Knockout</option>
          </select>
        </div>
        <div className="flex flex-col gap-1 grow max-w-md">
          <label htmlFor="tournament-name" className="text-sm text-muted-foreground">Tournament name (optional)</label>
          <input id="tournament-name" className={field} value={name} maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </div>
      </div>
      <p className="max-w-3xl text-sm text-muted-foreground">
        {format === 'knockout'
          ? 'Lose and you’re out. Entrants are seeded in the order below, and the top seeds get any byes. A draw is replayed once with the seats swapped; after a second draw the better seed goes through.'
          : 'Everyone plays everyone. A win is 1 point and a draw a half; equal points are split by the points of the opponents beaten.'}{' '}
        Give every entrant its own name.
      </p>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {entrants.map((seat, i) => (
          <div key={i} className="flex flex-col gap-2 min-w-0">
            <SeatEditor game={game} color={`entrant-${i + 1}`} seat={seat} onChange={(s) => setEntrants((all) => all.map((x, k) => (k === i ? s : x)))} />
            {n > 2 && (
              <button type="button" className="self-end px-2 py-1 font-mono text-xs text-muted-foreground hover:text-accent" onClick={() => setEntrants((all) => all.filter((_, k) => k !== i))}>
                Remove entrant {i + 1}
              </button>
            )}
          </div>
        ))}
      </div>
      {n < MAX && <Button type="button" variant="outline" className="self-start min-h-[40px]" onClick={() => setEntrants((all) => [...all, blank('external')])}>Add an entrant</Button>}
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="timeout" className="text-sm text-muted-foreground">Seconds per move</label>
          <input id="timeout" type="number" inputMode="numeric" required min={1} max={3600} step={1} className={`${field} w-32 user-invalid:border-destructive`} value={timeoutS} onChange={(e) => setTimeoutS(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="parallel" className="text-sm text-muted-foreground">Matches at once</label>
          <select id="parallel" className={`${field} w-32`} value={parallel} onChange={(e) => setParallel(Number(e.target.value))}>
            {[1, 2, 3, 4].map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </div>
        {format === 'round-robin' && (
          <label className="flex min-h-[40px] items-center gap-2 font-mono text-sm">
            <input type="checkbox" className="size-5 accent-[hsl(var(--accent))]" checked={twice} onChange={(e) => setTwice(e.target.checked)} />
            Play each pairing twice, seats swapped
          </label>
        )}
        <label className="flex min-h-[40px] items-center gap-2 font-mono text-sm">
          <input type="checkbox" role="switch" className="size-5 accent-[hsl(var(--accent))]" checked={chat} onChange={(e) => setChat(e.target.checked)} />
          Message board
        </label>
      </div>
      <Button type="submit" disabled={busy} className="self-start bg-accent text-accent-foreground hover:bg-accent/80 min-h-[40px]">
        {busy ? 'Starting…' : `Start tournament (${matches} match${matches === 1 ? '' : 'es'})`}
      </Button>
      {error && <p role="alert" className="text-destructive font-mono text-sm wrap-break-word">{error}</p>}
    </form>
  );
}
