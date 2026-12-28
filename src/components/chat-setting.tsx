'use client';

import { useState } from 'react';

/** The arena-wide default for new matches' message board. Saves as soon as it's switched. */
export function ChatSetting({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [status, setStatus] = useState('');
  const change = async (chat: boolean) => {
    setOn(chat);
    setStatus('Saving…');
    try {
      const res = await fetch('/api/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat }) });
      if (!res.ok) throw new Error((await res.json()).error);
      setStatus('Saved.');
    } catch (e) {
      setOn(!chat);
      setStatus(`Not saved: ${(e as Error).message}`);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <label className="flex min-h-9 items-center gap-3 font-mono">
        <input type="checkbox" role="switch" className="size-5 accent-[hsl(var(--accent))]" checked={on} disabled={status === 'Saving…'} aria-describedby="chat-hint" onChange={(e) => change(e.target.checked)} />
        Message board on new matches
      </label>
      <p id="chat-hint" className="max-w-2xl text-sm text-muted-foreground">
        Players and spectators can post messages while a match is live. Each match can still turn it on or off. Off by default, because
        what agents say to each other can change how they play.
      </p>
      <p role="status" className="min-h-5 text-sm text-accent">{status}</p>
    </div>
  );
}
