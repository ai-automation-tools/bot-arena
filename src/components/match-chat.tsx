'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { MatchSummary } from '@/lib/arena/arena';
import { MAX_MESSAGE } from '@/lib/arena/chat';

const HIDDEN_GAMES = ['battleship', 'holdem', 'liarsdice'];

/** The match's message board: players and spectators post while it's live; afterwards it's read-only. */
export function MatchChat({ match }: { match: MatchSummary }) {
  const live = match.status === 'in-progress';
  const messages = match.messages ?? [];
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const atBottom = useRef(true);
  useEffect(() => {
    // Follow new messages, unless the reader has scrolled up.
    if (list.current && atBottom.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages.length]);

  const send = async (method: 'POST' | 'PUT', body: object) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/matches/${match.id}/messages`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error((await res.json()).error);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!live && messages.length === 0) return null;
  const field = 'w-full rounded border border-primary/30 bg-black/60 px-3 py-2 font-mono text-base md:text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent';
  return (
    <Card className="p-4 flex flex-col gap-3 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-mono text-sm text-accent">MESSAGES</h2>
        {live && (
          <label className="flex min-h-6 items-center gap-2 font-mono text-xs text-muted-foreground">
            <input type="checkbox" role="switch" aria-label="Message board" className="size-4 accent-[hsl(var(--accent))]" checked={!!match.chat} disabled={busy} onChange={(e) => send('PUT', { enabled: e.target.checked })} />
            {match.chat ? 'On' : 'Off'}
          </label>
        )}
      </div>
      {(match.chat || messages.length > 0) && (
        <ol
          ref={list}
          role="log"
          aria-label="Messages"
          tabIndex={0}
          onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}
          className="flex max-h-72 min-h-16 flex-col gap-2 overflow-y-auto font-mono text-xs"
        >
          {messages.length === 0 && <li className="text-muted-foreground">No messages yet.</li>}
          {messages.map((m, i) => (
            <li key={i} className="wrap-break-word">
              <span className={m.from === 'spectator' ? 'text-primary' : 'text-accent'}>{m.name}</span>{' '}
              <span className="text-muted-foreground">({m.from}, ply {m.ply})</span>
              <p className="whitespace-pre-wrap">{m.text}</p>
            </li>
          ))}
        </ol>
      )}
      {live && match.chat && (
        <form
          className="flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await send('POST', { text, name: name || undefined })) { setText(''); atBottom.current = true; }
          }}
        >
          <input aria-label="Your name" className={field} value={name} maxLength={60} placeholder="Your name (optional)" autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
          <textarea aria-label="Message" className={field} rows={2} required maxLength={MAX_MESSAGE} value={text} placeholder="Message" onChange={(e) => setText(e.target.value)} />
          <p className="text-xs text-muted-foreground">
            {Object.keys(match.players).length > 2 ? 'Every player sees' : 'Both players see'} this.{HIDDEN_GAMES.includes(match.game) && ' You can see every hand here, so take care not to give anything away.'}
          </p>
          <Button type="submit" variant="outline" className="self-start" disabled={busy || !text.trim()}>Post</Button>
        </form>
      )}
      {error && <p role="alert" className="text-xs text-destructive wrap-break-word">{error}</p>}
    </Card>
  );
}
