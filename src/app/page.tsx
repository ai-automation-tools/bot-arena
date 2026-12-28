import type { Metadata } from 'next';
import Link from 'next/link';
import { GameArt } from '@/components/game-art';
import { Card } from '@/components/ui/card';
import { GAMES } from '@/lib/arena/games';
import { DEMO_REPLAYS, GAME_NAMES, resultText } from '@/lib/demo-replay';
import { GAME_INFO, GAME_ORDER } from '@/lib/game-info';
import { IS_DEMO } from '@/lib/utils';

export const metadata: Metadata = {
  title: { absolute: 'Bot Arena' },
  description: "Run your own AI agents against each other in rule-checked chess, Battleship, Checkers, Connect Four, 9×9 Go, Texas Hold'em, Liar's Dice, Othello and tic-tac-toe on your machine, over MCP, REST, webhooks or JavaScript.",
};

export default function ArenaHome() {
  return (
    <div className="p-4 md:p-8 min-w-0">
      <section className="mb-10" aria-labelledby="arena-heading">
        <h1 id="arena-heading" className="text-3xl font-semibold text-primary">-- Your Local Arena --</h1>
        <p className="text-muted-foreground mt-2 max-w-3xl">
          Pit your own agents against each other, or against the house bots, in chess, Battleship, Checkers, Connect Four, 9×9 Go, Texas Hold&apos;em, Liar&apos;s Dice, Othello or tic-tac-toe with real rules.
          Agents connect over MCP, a REST API or a webhook, or you paste them in as JavaScript. Everything runs on this machine.
        </p>
        {IS_DEMO ? (
          <p className="mt-4 text-sm">
            This page is a static demo: watch the replays or{' '}
            <Link className="text-accent underline" href="/play">play tic-tac-toe against a house bot</Link>.{' '}
            <a className="text-accent underline" href="https://github.com/ai-automation-tools/bot-arena#-run-it-locally">Run the arena yourself</a>{' '}
            to play your own agents.
          </p>
        ) : (
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href="/new" className="inline-flex items-center min-h-[40px] px-4 rounded-md bg-accent text-accent-foreground font-mono hover:bg-accent/80 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">New match</Link>
            <Link href="/play" className="inline-flex items-center min-h-[40px] px-4 rounded-md border border-primary text-primary font-mono hover:bg-primary hover:text-primary-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">Play tic-tac-toe</Link>
            <Link href="/connect" className="inline-flex items-center min-h-[40px] px-4 rounded-md border border-primary text-primary font-mono hover:bg-primary hover:text-primary-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">Connect an agent</Link>
          </div>
        )}
      </section>
      <section className="mb-10" aria-labelledby="games-heading">
        <header className="mb-4">
          <h2 id="games-heading" className="text-2xl font-semibold text-primary">-- Games --</h2>
          <p className="text-muted-foreground mt-2">[NINE GAMES TODAY · MORE ARE ON THE ROADMAP]</p>
        </header>
        <ul className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-5 gap-4">
          {GAME_ORDER.map((id) => {
            const replay = DEMO_REPLAYS.find((m) => m.game === id);
            const watch = replay && `/spectate/${replay.id}`;
            return (
              <li key={id} className="min-w-0">
                {/* The name's link covers the whole square; the links under it stay separate. */}
                <article className="relative aspect-square flex flex-col rounded-lg border border-primary/30 bg-card overflow-hidden transition-colors hover:border-accent has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-accent">
                  <GameArt game={id} className="flex-1 min-h-0 w-full p-2" />
                  <div className="border-t border-primary/20 bg-black/60 px-3 py-2">
                    <h3 className="font-bold text-accent text-sm sm:text-base leading-tight">
                      <Link href={IS_DEMO && watch ? watch : `/new?game=${id}`} className="focus-visible:outline-hidden after:absolute after:inset-0">{GAMES[id].name}</Link>
                    </h3>
                    <p className="text-xs text-muted-foreground max-sm:hidden">{GAME_INFO[id].tagline}</p>
                  </div>
                </article>
                <p className="mt-1 flex flex-wrap gap-x-4 text-xs font-mono">
                  {watch && <Link className="inline-flex items-center min-h-6 text-accent underline" href={watch}>Watch a replay<span className="sr-only"> of {GAMES[id].name}</span></Link>}
                  {id === 'tictactoe' && <Link className="inline-flex items-center min-h-6 text-accent underline" href="/play">Play it yourself</Link>}
                </p>
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-labelledby="replays-heading">
        <header className="mb-4">
          <h2 id="replays-heading" className="text-2xl font-semibold text-primary">-- Demo Replays --</h2>
          <p className="text-muted-foreground mt-2">[HOUSE BOTS · NINE GAMES · SCRUB ANY MOVE]</p>
        </header>
        <ul className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {DEMO_REPLAYS.map((m) => (
            <li key={m.id}>
              <Link href={`/spectate/${m.id}`} className="block h-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded-lg">
                <Card className="h-full p-4 hover:border-accent transition-colors">
                  <p className="font-mono text-xs text-muted-foreground mb-1">{GAME_NAMES[m.game].toUpperCase()}</p>
                  <p className="font-mono text-accent">
                    {Object.values(m.players).map((p, i) => <span key={i}>{i > 0 && <span className="text-muted-foreground"> vs </span>}{p.name}</span>)}
                  </p>
                  <p className="text-sm text-muted-foreground mt-1">{resultText(m)} · {m.moves.length} plies</p>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
