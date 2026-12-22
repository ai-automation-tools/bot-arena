import type { DemoMatch } from "./demo-match";
import { playTttDemo } from "./protocols/tictactoe";
import { playC4Demo } from "./protocols/connect4";
import { playOthelloDemo } from "./protocols/othello";
import { playCheckersDemo } from "./protocols/checkers";
import { playGoDemo } from "./protocols/go";
import { playBattleshipDemo } from "./protocols/battleship";
import { playHoldemDemo } from "./protocols/holdem";
import { playLiarsDiceDemo } from "./protocols/liarsdice";
import type { ReplayMatch } from "./replay";
import engineVsRandom from "@/data/demo-matches/engine-vs-random.json";
import randomVsEngine from "@/data/demo-matches/random-vs-engine.json";
import engineVsEngine from "@/data/demo-matches/engine-vs-engine.json";

// The replay helpers live in replay.ts (the browser needs them); re-exported for the server pages and tests.
export { replayPositions, resultText, GAME_NAMES, type ReplayMatch } from "./replay";

const fromChessFixture = (m: DemoMatch): ReplayMatch => ({
  id: m.id,
  game: "chess",
  players: { white: m.white, black: m.black },
  startPosition: m.startFen,
  moves: m.moves,
  result: m.result,
  seed: m.seed,
  finalFen: m.finalFen,
});

/** The demo games, in the order the lobby lists them. Every non-chess replay is played at build time. */
export const DEMO_REPLAYS: ReplayMatch[] = [
  ...([engineVsRandom, randomVsEngine, engineVsEngine] as DemoMatch[]).map(fromChessFixture),
  playTttDemo("ttt-minimax-vs-random", 7, "search-engine", "random-mover"),
  playTttDemo("ttt-random-vs-minimax", 11, "random-mover", "search-engine"),
  playTttDemo("ttt-minimax-vs-minimax", 3, "search-engine", "search-engine"),
  playC4Demo("c4-deep-vs-minimax", 4, "strong-engine", "search-engine"),
  playC4Demo("c4-minimax-vs-random", 2, "search-engine", "random-mover"),
  playOthelloDemo("othello-deep-vs-minimax", 5, "strong-engine", "search-engine"),
  playOthelloDemo("othello-minimax-vs-random", 3, "search-engine", "random-mover"),
  playCheckersDemo("checkers-deep-vs-minimax", 3, "strong-engine", "search-engine"),
  playCheckersDemo("checkers-minimax-vs-random", 2, "search-engine", "random-mover"),
  playGoDemo("go-mc-vs-tactical", 1, "strong-engine", "search-engine"),
  playGoDemo("go-tactical-vs-random", 2, "search-engine", "random-mover"),
  playBattleshipDemo("battleship-prob-vs-hunt", 2, "strong-engine", "search-engine"),
  playBattleshipDemo("battleship-hunt-vs-random", 1, "search-engine", "random-mover"),
  playHoldemDemo("holdem-mc-vs-tag", 3, "strong-engine", "search-engine"),
  playHoldemDemo("holdem-tag-vs-random", 1, "search-engine", "random-mover"),
  playLiarsDiceDemo("liarsdice-reader-vs-odds", 4, "strong-engine", "search-engine"),
  playLiarsDiceDemo("liarsdice-odds-vs-random", 1, "search-engine", "random-mover"),
];

export function getDemoReplay(id: string): ReplayMatch | undefined {
  return DEMO_REPLAYS.find((m) => m.id === id);
}
