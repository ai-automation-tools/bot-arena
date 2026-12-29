'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ConnectSnippets } from '@/components/connect-snippets';
import { Button } from '@/components/ui/button';
import type { Pairing, TournamentSummary } from '@/lib/arena/tournament';
import { GAME_NAMES } from '@/lib/replay';
import { forgetSeatTokens, useSeatTokens } from '@/lib/seat-tokens';

/** What a round is called: numbered, except the last three of a knockout. */
function roundName(t: TournamentSummary, round: number) {
  const left = Math.max(...t.pairings.map((p) => p.round)) - round;
  return (t.format === 'knockout' && ['Final', 'Semi-finals', 'Quarter-finals'][left]) || `Round ${round}`;
}

function PairingCard({ t, p }: { t: TournamentSummary; p: Pairing }) {
  const score = (i: number) => p.games.reduce((n, game) => n + (game.winner === i ? 1 : game.winner === null ? 0.5 : 0), 0);
  const over = t.status !== 'in-progress';
  return (
    <li className="rounded border border-primary/30 bg-card p-3 font-mono text-sm">
      {[p.a, p.b].map((i, side) => (
        <div key={side} className={`flex justify-between gap-3 ${p.winner !== undefined && p.winner !== i ? 'text-muted-foreground' : ''}`}>
          <span className="wrap-anywhere">{i !== null ? t.entrants[i].name : p.bye ? '(bye)' : 'to be decided'}{p.winner !== undefined && p.winner === i && !p.bye && <span className="text-accent"> ✓<span className="sr-only"> goes through</span></span>}</span>
          {i !== null && p.games.some((game) => game.winner !== undefined) && <span className="tabular-nums">{score(i)}</span>}
        </div>
      ))}
      <div className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground">
        {p.games.map((game, k) => (
          <Link key={game.match} href={`/matches/${game.match}`} className="inline-flex min-h-6 items-center text-accent underline">
            {game.winner === undefined ? <span className="text-green-400">Watch live</span> : `Replay${p.games.length > 1 ? ` ${k + 1}` : ''}`}
            <span className="sr-only"> {t.entrants[p.a!].name} against {t.entrants[p.b!].name}</span>
          </Link>
        ))}
        {!p.games.length && !p.bye && <span>{over ? 'not played' : 'to play'}</span>}
      </div>
    </li>
  );
}

/** Polls the tournament every two seconds while it runs: standings, pairings, and the agents' tokens for whoever started it. */
export function TournamentView({ id }: { id: string }) {
  const [t, setT] = useState<TournamentSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const tokens = useSeatTokens(id);
  // A stopped tournament's last matches still finish, so keep polling until they have.
  const live = !!t && (t.status === 'in-progress' || t.pairings.some((p) => p.games.some((game) => game.winner === undefined)));

  useEffect(() => {
    if (t && !live) forgetSeatTokens(id);
  }, [id, t, live]);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let again = 2000;
      try {
        const res = await fetch(`/api/tournaments/${id}`, { cache: 'no-store' });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error);
        if (stop) return;
        setT(body);
        setError(null);
        if (body.status !== 'in-progress' && !body.pairings.some((p: Pairing) => p.games.some((game) => game.winner === undefined))) again = 0;
      } catch (e) {
        if (stop) return;
        setError((e as Error).message);
      }
      if (again) timer = setTimeout(poll, again);
    };
    poll();
    return () => { stop = true; clearTimeout(timer); };
  }, [id]);

  async function stopIt() {
    setAsking(false);
    const res = await fetch(`/api/tournaments/${id}/stop`, { method: 'POST' });
    const body = await res.json();
    if (res.ok) setT(body);
    else setError(body.error);
  }

  if (!t) {
    return error
      ? <p role="alert" className="text-destructive font-mono">Can&apos;t load tournament {id}: {error}. <Link className="underline" href="/tournaments">All tournaments</Link></p>
      : <p className="font-mono text-muted-foreground">Loading tournament {id}…</p>;
  }

  const rounds = [...new Set(t.pairings.map((p) => p.round))];
  const missing = t.entrants.filter((e) => !e.ready).map((e) => e.name);
  const champions = t.standings.filter((r) => r.rank === 1).map((r) => r.name).join(' and ');
  const roundRobin = t.format === 'round-robin';
  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-primary wrap-anywhere">{t.name}</h1>
        <p className="text-muted-foreground">
          {GAME_NAMES[t.game]} · {roundRobin ? 'round robin' : 'knockout'} · {t.entrants.length} entrants · {t.turnTimeoutMs / 1000}s per move · {t.parallel} match{t.parallel === 1 ? '' : 'es'} at once
        </p>
        <p role="status" className="font-mono">
          {t.status === 'completed' ? <>Won by <span className="text-accent">{champions}</span></>
            : t.status === 'stopped' ? <span className="text-destructive">Stopped{t.error ? `: ${t.error}` : ''}</span>
            : <><span className="text-green-400">LIVE</span>{missing.length > 0 && ` · waiting for ${missing.join(', ')} to connect`}</>}
        </p>
        {error && <p role="alert" className="text-destructive font-mono text-sm">{error}</p>}
        {t.status === 'in-progress' && (asking ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>Stop for good? Matches being played will finish; no more will start.</span>
            <Button variant="destructive" className="min-h-[36px]" onClick={stopIt}>Yes, stop it</Button>
            <Button variant="outline" className="min-h-[36px]" onClick={() => setAsking(false)}>Keep going</Button>
          </div>
        ) : <Button variant="outline" className="self-start min-h-[36px]" onClick={() => setAsking(true)}>Stop tournament</Button>)}
      </header>

      {live && tokens && (
        <details open={missing.length > 0}>
          <summary className="cursor-pointer font-mono text-accent">Tokens for your agents</summary>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">Each agent gets one token for the whole tournament, so you start it once. Its matches begin when it has connected. The tokens stay in this tab until the end.</p>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 mt-4">
            {Object.entries(tokens).map(([name, token]) => <ConnectSnippets key={name} entrant={{ tournamentId: id, name, token }} />)}
          </div>
        </details>
      )}

      <section aria-labelledby="standings" className="min-w-0">
        <h2 id="standings" className="mb-3 font-mono text-accent">STANDINGS</h2>
        <div className="max-w-3xl overflow-x-auto rounded-lg border border-primary/30" role="region" aria-label="Standings table" tabIndex={0}>
          <table className="w-full font-mono text-sm tabular-nums [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2">
            <thead className="bg-black/60 text-muted-foreground">
              <tr>
                <th scope="col" className="text-right">#</th>
                <th scope="col" className="text-left">Entrant</th>
                {['Played', 'Won', 'Drawn', 'Lost', ...(roundRobin ? ['Points', 'Tiebreak'] : [])].map((h) => <th key={h} scope="col" className="text-right">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {t.standings.map((r) => (
                <tr key={r.name} className="border-t border-primary/20">
                  <td className="text-right text-muted-foreground">{r.rank}</td>
                  <th scope="row" className="text-left font-normal text-accent wrap-anywhere">{r.name}</th>
                  {[r.played, r.won, r.drawn, r.lost, ...(roundRobin ? [r.points, r.tiebreak] : [])].map((n, c) => <td key={c} className="text-right">{n}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="matches" className="min-w-0">
        <h2 id="matches" className="mb-3 font-mono text-accent">{roundRobin ? 'MATCHES' : 'BRACKET'}</h2>
        <div className={roundRobin ? 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6' : 'relative flex gap-6 overflow-x-auto pb-2'} {...(roundRobin ? {} : { role: 'region', 'aria-label': 'Bracket', tabIndex: 0 })}>
          {rounds.map((round) => (
            <div key={round} className={roundRobin ? 'min-w-0' : 'flex w-60 shrink-0 flex-col'}>
              <h3 className="mb-2 text-sm text-muted-foreground">{roundName(t, round)}</h3>
              <ul className={`flex flex-col gap-3 ${roundRobin ? '' : 'grow justify-around'}`}>
                {t.pairings.filter((p) => p.round === round).map((p, i) => <PairingCard key={i} t={t} p={p} />)}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
