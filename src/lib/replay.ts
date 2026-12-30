import { Chess } from "chess";
import type { GameId, MoveRecord } from "./arena/games";
import { applyTttMove, createTttState } from "./protocols/tictactoe";
import { applyC4Move, createC4State } from "./protocols/connect4";
import { applyOthelloMove, createOthelloState } from "./protocols/othello";
import { applyCheckersMove, createCheckersState } from "./protocols/checkers";
import { applyGoMove, createGoState } from "./protocols/go";
import { applyBattleshipMove, battleshipPosition, createBattleshipState } from "./protocols/battleship";
import { applyHoldemMove, createHoldemState, holdemPosition } from "./protocols/holdem";
import { applyLiarsDiceMove, createLiarsDiceState, liarsDicePosition } from "./protocols/liarsdice";
import { describeResult } from "./arena/result-text";

/**
 * Replaying a match in the browser: what the player needs and every position along the way. Kept apart from
 * `demo-replay.ts` so the client bundle doesn't play the demo games on load.
 */

/** What the replay player needs: a demo game, a saved match, or one still being played. */
export interface ReplayMatch {
  id: string;
  game: GameId;
  /** Keyed by seat, first mover first. */
  players: Record<string, { name: string }>;
  startPosition: string;
  /** A live game that hides its hands from watchers: every position, already masked by the arena. Used as they are. */
  positions?: string[];
  moves: MoveRecord[];
  /** Absent while the game is still going. */
  result?: { winner?: string | null; reason: string } | null;
  /** Whose move it is right now (for live matches whose turn order isn't strictly alternating). */
  toMove?: string;
  seed?: number;
  /** Chess fixtures: the position the stored game ends on, checked by the tests. */
  finalFen?: string;
}

/** Display names, for labels that don't need the whole game registry. */
export const GAME_NAMES: Record<GameId, string> = {
  chess: "Chess",
  tictactoe: "Tic-tac-toe",
  connect4: "Connect Four",
  othello: "Othello",
  checkers: "Checkers",
  go: "Go (9×9)",
  battleship: "Battleship",
  holdem: "Texas Hold'em",
  liarsdice: "Liar's Dice",
};

/**
 * Every position of a match: index 0 is the start, index n is the position after ply n.
 * Throws if a stored move is illegal, so a stale fixture fails loudly instead of drawing nonsense.
 */
export function replayPositions(match: ReplayMatch): string[] {
  if (match.positions) return match.positions;
  if (match.game === "tictactoe") {
    let state = createTttState(match.startPosition);
    return [state.board, ...match.moves.map(({ san }) => (state = applyTttMove(state, san)).board)];
  }
  if (match.game === "connect4") {
    let state = createC4State(match.startPosition);
    return [state.board, ...match.moves.map(({ san }) => (state = applyC4Move(state, san)).board)];
  }
  if (match.game === "othello") {
    let state = createOthelloState(match.startPosition);
    return [state.board, ...match.moves.map(({ san }) => (state = applyOthelloMove(state, san)).board)];
  }
  if (match.game === "checkers") {
    let state = createCheckersState(match.startPosition);
    return [state.board, ...match.moves.map(({ san }) => (state = applyCheckersMove(state, san)).board)];
  }
  if (match.game === "go") {
    let state = createGoState(match.startPosition);
    return [state.board, ...match.moves.map(({ san }) => (state = applyGoMove(state, san)).board)];
  }
  if (match.game === "battleship") {
    let state = createBattleshipState(match.startPosition);
    return [battleshipPosition(state), ...match.moves.map(({ san }) => battleshipPosition((state = applyBattleshipMove(state, san))))];
  }
  if (match.game === "holdem") {
    let state = createHoldemState(match.startPosition);
    return [holdemPosition(state), ...match.moves.map(({ san }) => holdemPosition((state = applyHoldemMove(state, san))))];
  }
  if (match.game === "liarsdice") {
    let state = createLiarsDiceState(match.startPosition);
    return [liarsDicePosition(state), ...match.moves.map(({ san }) => liarsDicePosition((state = applyLiarsDiceMove(state, san))))];
  }
  const game = new Chess(match.startPosition);
  return [
    match.startPosition,
    ...match.moves.map(({ from, to, promotion }) => {
      game.move({ from: from!, to: to!, promotion });
      return game.fen();
    }),
  ];
}

/** "Minimax wins by three in a row", "Draw by full board", or whose move it is. */
export function resultText(match: ReplayMatch): string {
  const seats = Object.keys(match.players);
  if (!match.result) {
    const next = match.toMove ?? seats[match.moves.length % 2];
    return `${match.players[next]?.name ?? next} to move`;
  }
  return describeResult(match.result, (seat) => match.players[seat]?.name ?? seat);
}
