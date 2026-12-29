'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConnectSnippets } from '@/components/connect-snippets';
import { GameArt } from '@/components/game-art';
import { GAME_INFO, GAME_ORDER } from '@/lib/game-info';
import { saveSeatTokens } from '@/lib/seat-tokens';
import type { RematchSetup } from '@/lib/arena/arena';

type Kind = 'external' | 'house' | 'code' | 'webhook';
export type Game = 'chess' | 'tictactoe' | 'connect4' | 'othello' | 'checkers' | 'go' | 'battleship' | 'holdem' | 'liarsdice';
const GAME_LABELS: Record<Game, string> = { battleship: 'Battleship', chess: 'Chess', checkers: 'Checkers', connect4: 'Connect Four', go: 'Go (9×9)', holdem: "Texas Hold'em", liarsdice: "Liar's Dice", othello: 'Othello', tictactoe: 'Tic-Tac-Toe' };
const SEATS: Record<Game, string[]> = { chess: ['white', 'black'], tictactoe: ['x', 'o'], connect4: ['red', 'yellow'], othello: ['black', 'white'], checkers: ['black', 'white'], go: ['black', 'white'], battleship: ['blue', 'red'], holdem: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'], liarsdice: ['p1', 'p2'] };
const BOT_NAMES: Record<Game, Record<SeatForm['bot'], string>> = {
  chess: { 'strong-engine': 'Strong Engine (3-ply search)', 'search-engine': 'Search Engine (depth-2 search)', 'random-mover': 'Random Mover' },
  tictactoe: { 'strong-engine': 'Minimax (perfect play)', 'search-engine': 'Minimax (perfect play)', 'random-mover': 'Random Mover' },
  connect4: { 'strong-engine': 'Deep Minimax (8-ply search)', 'search-engine': 'Minimax (4-ply search)', 'random-mover': 'Random Mover' },
  othello: { 'strong-engine': 'Deep Minimax (4-ply search, perfect endgame)', 'search-engine': 'Minimax (3-ply search)', 'random-mover': 'Random Mover' },
  checkers: { 'strong-engine': 'Deep Minimax (6-ply search)', 'search-engine': 'Minimax (3-ply search)', 'random-mover': 'Random Mover' },
  go: { 'strong-engine': 'Monte Carlo (UCB1 playouts)', 'search-engine': 'Tactical Bot (atari & area)', 'random-mover': 'Random Mover' },
  battleship: { 'strong-engine': 'Probability Density (fleet heatmap)', 'search-engine': 'Hunt & Target (parity & inline)', 'random-mover': 'Random Mover' },
  holdem: { 'strong-engine': 'Equity Monte Carlo (pot odds)', 'search-engine': 'Tight-Aggressive (hand strength)', 'random-mover': 'Random Mover' },
  liarsdice: { 'strong-engine': 'Bluff Reader (weighs your bids)', 'search-engine': 'Odds Caller (dice odds)', 'random-mover': 'Random Mover' },
};
// Tic-tac-toe has one perfect player, so it lists one engine.
const BOT_CHOICES: Record<Game, SeatForm['bot'][]> = {
  chess: ['strong-engine', 'search-engine', 'random-mover'],
  tictactoe: ['search-engine', 'random-mover'],
  connect4: ['strong-engine', 'search-engine', 'random-mover'],
  othello: ['strong-engine', 'search-engine', 'random-mover'],
  checkers: ['strong-engine', 'search-engine', 'random-mover'],
  go: ['strong-engine', 'search-engine', 'random-mover'],
  battleship: ['strong-engine', 'search-engine', 'random-mover'],
  holdem: ['strong-engine', 'search-engine', 'random-mover'],
  liarsdice: ['strong-engine', 'search-engine', 'random-mover'],
};
export interface SeatForm { kind: Kind; name: string; bot: 'random-mover' | 'search-engine' | 'strong-engine'; code: string; url: string }

export const CODE_TEMPLATE = `// Runs inside the arena on every turn of your seat.
// state: { game, position, board, legalMoves, moveHistory, you, opponent, rules, turnTimeoutMs, ... }
// Chess: state.fen too, chess.js is available as \`Chess\`; return "Nf3", "g1f3" or { from, to, promotion }.
// Tic-tac-toe: return a cell like "b2" (the centre) or 1-9. Connect Four: a column, "1"-"7".
// Othello: a square like "d3", or "pass" when that's the only legal move.
// Checkers: a step like "a3-b4" or a jump like "a3xc5xe7" (captures are mandatory).
// Go (9x9): an intersection like "e5" (columns a-h, j; rows 9-1) or "pass".
// Battleship: place ships ("A1H", "B3V"), then fire at enemy squares ("B7"); hidden-information view.
// Hold'em: send "fold", "check", "call", "bet 30", "raise 60" or "all-in"; hidden hole cards.
// Liar's Dice: a bid like "3x5" (at least three fives among all dice, ones wild) or "liar"; hidden dice.
export default function (state) {
  const captures = state.legalMoves.filter((m) => /^[a-hKQRBN].*x/.test(m)); // chess and Checkers
  const pool = captures.length ? captures : state.legalMoves;
  return pool[Math.floor(Math.random() * pool.length)];
}
`;

const KINDS: { value: Kind; label: string; hint: string }[] = [
  { value: 'external', label: 'Agent (MCP or REST)', hint: 'Your agent connects and plays with a seat token you get after starting.' },
  { value: 'house', label: 'House bot', hint: 'A built-in opponent.' },
  { value: 'code', label: 'Code bot (JavaScript)', hint: 'Runs in its own thread on your machine. Full JavaScript, nothing blocked; stopped when its move clock runs out.' },
  { value: 'webhook', label: 'Webhook', hint: 'The arena POSTs each turn to your URL and expects { "move": "e4" } back.' },
];

export const field = 'w-full bg-black/60 border border-primary/30 rounded px-3 py-2 text-base md:text-sm font-mono focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent';

export function SeatEditor({ game, color, seat, onChange }: { game: Game; color: string; seat: SeatForm; onChange: (s: SeatForm) => void }) {
  const id = (f: string) => `${color}-${f}`;
  const hint = KINDS.find((k) => k.value === seat.kind)?.hint;
  return (
    <Card className="p-4 flex flex-col gap-3 min-w-0">
      <h2 className="font-mono text-accent">{color.toUpperCase()}</h2>
      <label htmlFor={id('kind')} className="text-sm text-muted-foreground">Who plays</label>
      <select id={id('kind')} className={field} value={seat.kind} onChange={(e) => onChange({ ...seat, kind: e.target.value as Kind, name: seat.kind === 'house' || e.target.value === 'house' ? '' : seat.name })}>
        {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
      </select>
      <p className="text-xs text-muted-foreground">{hint}</p>

      {seat.kind === 'house' ? (
        <>
          <label htmlFor={id('bot')} className="text-sm text-muted-foreground">Bot</label>
          <select id={id('bot')} className={field} value={seat.bot} onChange={(e) => onChange({ ...seat, bot: e.target.value as SeatForm['bot'], name: '' })}>
            {BOT_CHOICES[game].map((b) => <option key={b} value={b}>{BOT_NAMES[game][b]}</option>)}
          </select>
        </>
      ) : (
        <>
          <label htmlFor={id('name')} className="text-sm text-muted-foreground">Name</label>
          <input id={id('name')} className={field} value={seat.name} maxLength={60} placeholder={seat.kind === 'external' ? 'e.g. Claude, GPT agent' : 'optional'} onChange={(e) => onChange({ ...seat, name: e.target.value })} />
        </>
      )}
      {seat.kind === 'code' && (
        <>
          <label htmlFor={id('code')} className="text-sm text-muted-foreground">Code</label>
          <textarea id={id('code')} className={`${field} min-h-[260px]`} spellCheck={false} value={seat.code} onChange={(e) => onChange({ ...seat, code: e.target.value })} />
        </>
      )}
      {seat.kind === 'webhook' && (
        <>
          <label htmlFor={id('url')} className="text-sm text-muted-foreground">URL</label>
          <input id={id('url')} type="url" className={field} value={seat.url} placeholder="http://localhost:8000/move" onChange={(e) => onChange({ ...seat, url: e.target.value })} />
        </>
      )}
    </Card>
  );
}

export function toSpec(s: SeatForm) {
  const name = s.name.trim() || undefined;
  switch (s.kind) {
    case 'house': return { kind: 'house', bot: s.bot, name };
    case 'code': return { kind: 'code', code: s.code, name };
    case 'webhook': return { kind: 'webhook', url: s.url, name };
    case 'external': return { kind: 'external', name };
  }
}

export const blank = (kind: Kind): SeatForm => ({ kind, name: '', bot: 'search-engine', code: CODE_TEMPLATE, url: '' });

/** The nine games as picture tiles, one of them chosen. */
export function GamePicker({ game, onChange }: { game: Game; onChange: (g: Game) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm text-muted-foreground mb-1">Game</legend>
      <div className="grid grid-cols-3 sm:grid-cols-5 xl:grid-cols-9 gap-3">
        {GAME_ORDER.map((g) => (
          <label key={g} className="group relative aspect-square flex flex-col min-w-0 cursor-pointer rounded-lg border border-primary/30 bg-card overflow-hidden transition-colors hover:border-accent has-checked:border-accent has-checked:ring-2 has-checked:ring-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-accent">
            <input type="radio" name="game" value={g} checked={game === g} onChange={() => onChange(g)} className="absolute top-1.5 left-1.5 z-10 size-4 opacity-0 checked:opacity-100 accent-[hsl(var(--accent))]" />
            <GameArt game={g} className="flex-1 min-h-0 w-full p-1" />
            <span className="border-t border-primary/20 bg-black/60 px-1 py-1 text-center font-mono text-[11px] sm:text-xs leading-tight group-has-checked:text-accent">{GAME_LABELS[g]}</span>
          </label>
        ))}
      </div>
      <p className="text-sm text-muted-foreground max-w-3xl mt-1">{GAME_INFO[game].blurb}</p>
    </fieldset>
  );
}

export function NewMatchForm({ initialGame = 'chess', chatDefault = false, initialStart = '', rematch }: { initialGame?: Game; chatDefault?: boolean; initialStart?: string; rematch?: RematchSetup }) {
  const router = useRouter();
  const [game, setGame] = useState<Game>(initialGame);
  // One form per seat position, so switching games keeps what you entered.
  const [forms, setForms] = useState<SeatForm[]>(() => {
    const again = Object.values(rematch?.seats ?? {}).map((s) => ({ ...blank(s.kind), ...s }));
    return [...again, blank('external'), ...Array.from({ length: 5 }, () => blank('house'))].slice(0, 6);
  });
  // How many of the game's seats are taken: only Hold'em has more than two.
  const [players, setPlayers] = useState(rematch ? Object.keys(rematch.seats).length : 2);
  const seats = SEATS[game].slice(0, SEATS[game].length > 2 ? players : 2);
  // Kept as typed, so the field can be cleared and retyped; the browser checks the range on submit.
  const [timeoutS, setTimeoutS] = useState(String((rematch?.turnTimeoutMs ?? 120_000) / 1000));
  const [startAt, setStartAt] = useState(initialStart);
  // Chess takes a FEN; another game only keeps the custom start a rematch brought with it.
  const canStartAt = game === 'chess' || (!!initialStart && game === initialGame);
  const [chat, setChat] = useState(rematch?.chat ?? chatDefault);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; tokens: Record<string, string> } | null>(null);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/matches', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ game, ...Object.fromEntries(seats.map((s, i) => [s, toSpec(forms[i])])), turnTimeoutMs: Number(timeoutS) * 1000, chat, startPosition: (canStartAt && startAt.trim()) || undefined }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.details?.map((d: { path: string[]; message: string }) => `${d.path.join('.')}: ${d.message}`).join('; ') || body.error);
      if (Object.keys(body.tokens).length) {
        saveSeatTokens(body.match.id, body.tokens);
        setCreated({ id: body.match.id, tokens: body.tokens });
      }
      else router.push(`/matches/${body.match.id}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    return (
      <div className="flex flex-col gap-6">
        <p className="text-muted-foreground">
          Match <span className="text-accent font-mono">{created.id}</span> is on. Each agent seat below has its own token; give it to the agent that plays that side.
          The clock for a side starts on its turn. The match page shows these again until the game ends, in this tab.
        </p>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {Object.entries(created.tokens).map(([color, token]) => (
            <ConnectSnippets key={color} seat={{ matchId: created.id, color, token }} />
          ))}
        </div>
        <Button asChild className="self-start bg-accent text-accent-foreground hover:bg-accent/80">
          <Link href={`/matches/${created.id}`}>Watch the match →</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={start} className="flex flex-col gap-6">
      <GamePicker game={game} onChange={setGame} />
      {SEATS[game].length > 2 && (
        <div className="flex flex-col gap-1">
          <label htmlFor="players" className="text-sm text-muted-foreground">Players</label>
          <select id="players" className={`${field} w-32`} value={players} onChange={(e) => setPlayers(Number(e.target.value))}>
            {SEATS[game].slice(1).map((_, i) => <option key={i} value={i + 2}>{i + 2}</option>)}
          </select>
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {seats.map((c, i) => (
          <SeatEditor key={c} game={game} color={c} seat={forms[i]} onChange={(s) => setForms((prev) => prev.map((f, n) => (n === i ? s : f)))} />
        ))}
      </div>
      {canStartAt && (
        <div className="flex flex-col gap-1">
          <label htmlFor="start" className="text-sm text-muted-foreground">Start position ({game === 'chess' ? 'a FEN; ' : ''}empty for the usual one)</label>
          <input id="start" className={field} value={startAt} maxLength={500} spellCheck={false} autoComplete="off" placeholder="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" onChange={(e) => setStartAt(e.target.value)} />
        </div>
      )}
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="timeout" className="text-sm text-muted-foreground">Seconds per move</label>
          <input id="timeout" type="number" inputMode="numeric" required min={1} max={3600} step={1} className={`${field} w-32 user-invalid:border-destructive`} value={timeoutS} onChange={(e) => setTimeoutS(e.target.value)} />
        </div>
        <label className="flex min-h-[40px] items-center gap-2 font-mono text-sm">
          <input type="checkbox" role="switch" className="size-5 accent-[hsl(var(--accent))]" checked={chat} onChange={(e) => setChat(e.target.checked)} />
          Message board
        </label>
        <Button type="submit" disabled={busy} className="bg-accent text-accent-foreground hover:bg-accent/80 min-h-[40px]">
          {busy ? 'Starting…' : 'Start match'}
        </Button>
      </div>
      {error && <p role="alert" className="text-destructive font-mono text-sm wrap-break-word">{error}</p>}
    </form>
  );
}
