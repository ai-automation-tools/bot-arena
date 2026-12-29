'use client';

import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import type { Commentary, CommentaryMode } from '@/lib/arena/commentary';

const POLL_MS = 5000;
const MODES: Record<CommentaryMode, string> = { analyst: 'Analyst', hype: 'Hype', debug: 'Debug' };

/** Commentary on a live match, and its closing line. Not shown for a match that was already over when the page opened. */
export function MatchCommentary({ id, live }: { id: string; live: boolean }) {
  const [sawLive] = useState(live);
  const [mode, setMode] = useState<CommentaryMode>('analyst');
  const [said, setSaid] = useState<Commentary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sawLive) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let done = !live; // a finished match needs only its closing line
      if (document.hidden) {
        done = false; // nobody's looking, so don't spend a model call; ask again later
      } else {
        try {
          const res = await fetch(`/api/matches/${id}/commentary?mode=${mode}`, { cache: 'no-store' });
          const body = await res.json();
          if (!res.ok) throw new Error(body.error);
          if (stop) return;
          setSaid(body);
          setError(null);
        } catch (e) {
          if (stop) return;
          setError((e as Error).message);
          done = false;
        }
      }
      if (!stop && !done) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => { stop = true; clearTimeout(timer); };
  }, [id, live, mode, sawLive]);

  if (!sawLive) return null;
  return (
    <Card className="p-4 flex flex-col gap-3 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-mono text-sm text-accent">COMMENTARY</h2>
        <select
          aria-label="Commentary style"
          className="min-h-6 rounded border border-primary/30 bg-black/60 px-2 font-mono text-xs focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
          value={mode}
          onChange={(e) => setMode(e.target.value as CommentaryMode)}
        >
          {Object.entries(MODES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <p className="whitespace-pre-wrap wrap-break-word font-mono text-xs">{said?.commentary ?? 'Waiting for the first comment…'}</p>
      {said && (
        <p className="font-mono text-xs text-muted-foreground">
          After ply {said.ply} · {said.source === 'ai' ? 'written by an AI model' : (
            <>from a template{!said.note && <> (<a className="underline" href="https://bot-arena.ai-automation-tools.dev/docs/games.html#commentary">use an AI model</a>)</>}</>
          )}
        </p>
      )}
      {said?.note && <p className="text-xs text-muted-foreground">{said.note}</p>}
      {error && <p role="alert" className="text-xs text-destructive wrap-break-word">{error}</p>}
    </Card>
  );
}
