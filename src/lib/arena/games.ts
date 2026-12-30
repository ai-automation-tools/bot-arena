import { Chess } from "chess";
import { HOUSE_BOTS, seededRng, type HouseBotId } from "../house-bots";
import type { ProtocolDefinition } from "../match-runner";
import { chessProtocol, createChessState, type ChessMove, type ChessState } from "../protocols/chess";
import {
  TTT_HOUSE_BOTS, createTttState, parseTttMove, tictactoeProtocol, tttBoardText, tttLegalMoves, type TttMove, type TttState,
} from "../protocols/tictactoe";
import {
  C4_HOUSE_BOTS, c4BoardText, c4LegalMoves, connect4Protocol, createC4State, parseC4Move, type C4Move, type C4State,
} from "../protocols/connect4";
import {
  OTHELLO_HOUSE_BOTS, createOthelloState, othelloBoardText, othelloDiscs, othelloLegalMoves, othelloProtocol, parseOthelloMove, type OthelloMove, type OthelloState,
} from "../protocols/othello";
import {
  CHECKERS_HOUSE_BOTS, checkersBoardText, checkersLegalMoves, checkersPieces, checkersProtocol, createCheckersState, parseCheckersMove, type CheckersMove, type CheckersState,
} from "../protocols/checkers";
import {
  GO_HOUSE_BOTS, createGoState, goBoardText, goLegalMoves, goProtocol, goScore, parseGoMove, type GoMove, type GoState,
} from "../protocols/go";
import {
  BATTLESHIP_HOUSE_BOTS, battleshipBoardText, battleshipExtraView, battleshipLegalMoves, battleshipPosition,
  battleshipProtocol, battleshipVisibleHistory, createBattleshipState, parseBattleshipMove,
  type BattleshipMove, type BattleshipState,
} from "../protocols/battleship";
import {
  HOLDEM_HOUSE_BOTS, HOLDEM_SEATS, HOLDEM_WATCHER, createHoldemState, holdemBoardText, holdemExtraView, holdemLegalMoves, holdemOut, holdemPosition,
  holdemProtocol, leaveHoldem, parseHoldemMove, type HoldemMove, type HoldemSeat, type HoldemState,
} from "../protocols/holdem";
import {
  LIARSDICE_HOUSE_BOTS, createLiarsDiceState, liarsDiceBoardText, liarsDiceExtraView, liarsDiceLegalMoves, liarsDicePosition,
  liarsDiceProtocol, parseLiarsDiceMove, type LiarsDiceMove, type LiarsDiceState,
} from "../protocols/liarsdice";

/**
 * Every game the arena can run. A game is its rules (a match-runner protocol) plus what an agent
 * needs around them: seat names, move parsing, a text board, the legal moves and the house bots.
 * Adding a game is one entry here, one protocol file, and a board component for the replay.
 */

/** A move as an agent may send it. Chess: SAN, UCI or { from, to, promotion }. Tic-tac-toe: "b2" or 1–9. Connect Four: "1"–"7". Othello: "d3" or "pass". Checkers: "a3-b4" or "a3xc5xe7". Go: "e5" or "pass". Battleship: "A1H" (placement) or "B7" (shot). Hold'em: "fold", "check", "call", "bet 30", "raise 60". Liar's Dice: "3x5" or "liar". */
export type MoveInput = string | { from: string; to: string; promotion?: string };

/** A played move as a match stores it: its notation plus the game's own fields (chess: from, to, promotion). */
export type MoveRecord = { san: string; from?: string; to?: string; promotion?: string; /** Thinking time. Absent on games saved before 2026-12-28 and on moves played before a server restart. */ ms?: number };

export interface GameDef<S = unknown, M = unknown> {
  id: string;
  name: string;
  /** Seat ids, first mover first. They're also the keys an agent spec is sent under. */
  seats: readonly [string, string, ...string[]];
  /** Seats a match needs, taken in order; the rest are optional. Default: all of them. */
  minSeats?: number;
  protocol: ProtocolDefinition<S, M>;
  rules: string;
  /** Seats hold secrets while the match is live, so an agent only sees the state through its own seat's view. */
  hidden?: true;
  /** `players` is how many seats are taken, for games where that varies. */
  create(start?: string, players?: number): S;
  /**
   * The position as one string (chess: FEN; tic-tac-toe: 9 cells, Connect Four: 42, Othello & Checkers: 64,
   * Go: 81, Battleship: two 100-cell grids joined by "/"). Pass `seat` during an in-progress hidden-information
   * match to hide anything that seat may not see.
   */
  position(state: S, seat?: string): string;
  board(state: S, seat?: string): string;
  legalMoves(state: S): string[];
  parse(state: S, input: MoveInput): { move: M; san: string } | { error: string };
  record(move: M, san: string): MoveRecord;
  houseBotName(bot: HouseBotId): string;
  /** A house bot's move, in a notation `parse` reads. */
  houseBot(bot: HouseBotId, seed: number): (state: S, seat: string, timeoutMs: number) => MoveInput;
  /**
   * The position and board anyone may see while the game is being played: no seat's secrets. A hidden-information
   * game without these shows everything to whoever watches it live.
   */
  publicPosition?(state: S): string;
  publicBoard?(state: S): string;
  /** Extra fields for the turn view, e.g. chess's FEN or Battleship's per-seat fleet and sunk ships. */
  extraView?(state: S, seat?: string): Record<string, unknown>;
  /** Move history as `seat` is allowed to see it while a hidden-information game is in progress. */
  visibleHistory?(state: S, seat?: string): string[];
  /**
   * Matches of three or more seats: takes out a seat that resigned or forfeited, and the rest play on. Adds
   * `leftMove(seat)` to the state's move history, and `protocol.applyMove` accepts that so a saved match replays.
   */
  leave?(state: S, seat: string): S;
  /** Whether a seat is out of the match while others play on. */
  isOut?(state: S, seat: string): boolean;
}

/** Chess moves in any accepted notation, checked against the position. */
export function parseChessMove(fen: string, input: MoveInput): { move: ChessMove; san: string } | { error: string } {
  const chess = new Chess(fen);
  let candidate: MoveInput = input;
  if (typeof input === "string") {
    const s = input.trim();
    // Squares lowercase only: with /i, rank-disambiguated SAN like "B5c6" reads as UCI b5c6.
    const uci = /^([a-h][1-8])([a-h][1-8])([qrbnQRBN])?$/.exec(s);
    candidate = uci ? { from: uci[1].toLowerCase(), to: uci[2].toLowerCase(), promotion: uci[3]?.toLowerCase() } : s;
  }
  try {
    const m = chess.move(candidate as Parameters<Chess["move"]>[0]);
    return { move: { from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion as ChessMove["promotion"] } : {}) }, san: m.san };
  } catch {
    return { error: `Illegal or unreadable move ${JSON.stringify(input)}. Legal moves: ${chess.moves().join(", ")}` };
  }
}

const chess: GameDef<ChessState, ChessMove> = {
  id: "chess",
  name: "Chess",
  seats: ["white", "black"],
  protocol: chessProtocol,
  rules: 'Full chess rules. Send SAN ("Nf3", "e8=Q"), UCI ("g1f3") or { from, to, promotion }.',
  create: (start) => createChessState(start),
  position: (s) => s.fen,
  board: (s) => new Chess(s.fen).ascii(),
  legalMoves: (s) => new Chess(s.fen).moves(),
  parse: (s, input) => parseChessMove(s.fen, input),
  record: (m, san) => ({ ...m, san }),
  houseBotName: (bot) => HOUSE_BOTS[bot].name,
  houseBot(bot, seed) {
    const play = HOUSE_BOTS[bot].create(seededRng(seed));
    return (s, seat, timeoutMs) => play(s, { timeoutMs, playerId: seat }) as ChessMove;
  },
  extraView: (s) => ({ fen: s.fen }),
};

const tictactoe: GameDef<TttState, TttMove> = {
  id: "tictactoe",
  name: "Tic-Tac-Toe",
  seats: ["x", "o"],
  protocol: tictactoeProtocol,
  rules: 'Three in a row wins; a full board is a draw. X moves first. Send a cell: "b2" (columns a-c, rows 1-3 from the bottom) or 1-9 in reading order.',
  create: (start) => createTttState(start),
  position: (s) => s.board,
  board: (s) => tttBoardText(s.board),
  legalMoves: (s) => tttLegalMoves(s.board),
  parse: (s, input) => parseTttMove(s, input),
  record: (_m, san) => ({ san }),
  houseBotName: (bot) => TTT_HOUSE_BOTS[bot].name,
  houseBot(bot, seed) {
    const play = TTT_HOUSE_BOTS[bot].create(seededRng(seed));
    return (s) => play(s).cell;
  },
};

const connect4: GameDef<C4State, C4Move> = {
  id: "connect4",
  name: "Connect Four",
  seats: ["red", "yellow"],
  protocol: connect4Protocol,
  rules: 'Drop a disc into a column: send "1" to "7", left to right; it falls to the lowest empty cell. Four in a row across, up or diagonally wins; a full board is a draw. Red moves first.',
  create: (start) => createC4State(start),
  position: (s) => s.board,
  board: (s) => c4BoardText(s.board),
  legalMoves: (s) => c4LegalMoves(s.board),
  parse: (s, input) => parseC4Move(s, input),
  record: (_m, san) => ({ san }),
  houseBotName: (bot) => C4_HOUSE_BOTS[bot].name,
  houseBot(bot, seed) {
    const play = C4_HOUSE_BOTS[bot].create(seededRng(seed));
    return (s, _seat, timeoutMs) => String(play(s, timeoutMs).column);
  },
};

const othello: GameDef<OthelloState, OthelloMove> = {
  id: "othello",
  name: "Othello",
  seats: ["black", "white"],
  protocol: othelloProtocol,
  rules: 'Send a square like "d3" (columns a-h, rows 1-8 from the top) that traps a line of the other side\'s discs between it and one of yours; they flip to your colour. Only with no such square, send "pass". The game ends when neither side can move, and more discs wins. Black moves first.',
  create: (start) => createOthelloState(start),
  position: (s) => s.board,
  board: (s) => othelloBoardText(s.board),
  legalMoves: (s) => othelloLegalMoves(s),
  parse: (s, input) => parseOthelloMove(s, input),
  record: (_m, san) => ({ san }),
  houseBotName: (bot) => OTHELLO_HOUSE_BOTS[bot].name,
  houseBot(bot, seed) {
    const play = OTHELLO_HOUSE_BOTS[bot].create(seededRng(seed));
    return (s, _seat, timeoutMs) => play(s, timeoutMs).square;
  },
  extraView: (s) => ({ discs: othelloDiscs(s.board) }),
};

const checkers: GameDef<CheckersState, CheckersMove> = {
  id: "checkers",
  name: "Checkers",
  seats: ["black", "white"],
  protocol: checkersProtocol,
  rules: 'English draughts on 8x8 (columns a-h, rows 8-1; dark squares only). Black moves first from ranks 1-3 up toward rank 8. Send "a3-b4" for a step or "a3xc5" / "a3xc5xe7" for jumps. Captures and multi-jumps are mandatory; a man moves and captures forward only; reaching the back rank crowns it to a king (shown in uppercase) and ends its turn. No legal moves loses; 40 moves each side (80 plies) without a capture or promotion draws.',
  create: (start) => createCheckersState(start),
  position: (s) => s.board,
  board: (s) => checkersBoardText(s.board),
  legalMoves: (s) => checkersLegalMoves(s),
  parse: (s, input) => parseCheckersMove(s, input),
  record: (_m, san) => ({ san }),
  houseBotName: (bot) => CHECKERS_HOUSE_BOTS[bot].name,
  houseBot(bot, seed) {
    const play = CHECKERS_HOUSE_BOTS[bot].create(seededRng(seed));
    return (s, _seat, timeoutMs) => play(s, timeoutMs).notation;
  },
  extraView: (s) => ({ pieces: checkersPieces(s.board), quietPlies: s.quietPlies }),
};

const go: GameDef<GoState, GoMove> = {
  id: "go",
  name: "Go (9×9)",
  seats: ["black", "white"],
  protocol: goProtocol,
  rules: 'Go on a 9x9 board (columns a-h and j, skipping i; rows 9-1 from the top). Send an intersection like "e5" or "pass". Captures remove groups with no liberties; suicide and positional superko (repeating any earlier board) are illegal. Two consecutive passes end the game and every stone still on the board counts, so capture dead stones before you pass; area scoring with 7.5 komi for white decides the winner. Black moves first.',
  create: (start) => createGoState(start),
  position: (s) => s.board,
  board: (s) => goBoardText(s.board),
  legalMoves: (s) => goLegalMoves(s),
  parse: (s, input) => parseGoMove(s, input),
  record: (_m, san) => ({ san }),
  houseBotName: (bot) => GO_HOUSE_BOTS[bot].name,
  houseBot(bot, seed) {
    const play = GO_HOUSE_BOTS[bot].create(seededRng(seed));
    return (s, _seat, timeoutMs) => play(s, timeoutMs).point;
  },
  extraView: (s) => ({ captures: s.captures, score: goScore(s.board) }),
};

const battleship: GameDef<BattleshipState, BattleshipMove> = {
  id: "battleship",
  name: "Battleship",
  seats: ["blue", "red"],
  protocol: battleshipProtocol,
  hidden: true,
  rules: 'Battleship on a 10x10 grid (columns A-J, rows 1-10). First, a placement phase (10 plies alternating blue and red): place Carrier (5), Battleship (4), Cruiser (3), Submarine (3) and Destroyer (2) in order as e.g. "A1H" (right) or "A1V" (down); the board shows them as C, B, R, S and D. Then battle: alternate shots like "B7". Each seat sees its own fleet and only its shots (`X` hit, `o` miss) plus sunk ships on enemy waters; opponent placements stay hidden until the game ends. First to sink all 5 opponent ships wins. Blue moves first.',
  create: (start) => createBattleshipState(start),
  position: (s, seat) => battleshipPosition(s, seat),
  board: (s, seat) => battleshipBoardText(s, seat),
  legalMoves: (s) => battleshipLegalMoves(s),
  parse: (s, input) => parseBattleshipMove(s, input),
  record: (_m, san) => ({ san }),
  houseBotName: (bot) => BATTLESHIP_HOUSE_BOTS[bot].name,
  houseBot(bot, seed) {
    const play = BATTLESHIP_HOUSE_BOTS[bot].create(seededRng(seed));
    return (s, _seat, timeoutMs) => play(s, timeoutMs).notation;
  },
  extraView: (s, seat) => battleshipExtraView(s, seat),
  visibleHistory: (s, seat) => battleshipVisibleHistory(s, seat),
};

const holdem: GameDef<HoldemState, HoldemMove> = {
  id: "holdem",
  name: "Texas Hold'em",
  seats: HOLDEM_SEATS,
  minSeats: 2,
  protocol: holdemProtocol,
  hidden: true,
  rules: 'No-Limit Texas Hold\'em for 2 to 6 seats: 10 hands (default), 1,000 starting chips each, 5/10 blinds. The two seats after the button post the blinds and the seat after them acts first; after the flop, the first seat after the button does. With two players left, the button posts the small blind and acts first preflop, and the big blind acts first postflop. Send "fold", "check", "call", "bet <amount>" or "raise <total>" (any integer within betting bounds, not only the sizes listed; a raise total includes what you already bet this street; "all-in" works too). Each seat sees only its own hole cards until the match ends. A seat with no chips is out, and one that times out or resigns leaves with its chips while the rest play on. The most chips after the final hand wins, or the last seat left.',
  create: (start, players) => createHoldemState(start, players),
  position: (s, seat) => holdemPosition(s, seat),
  board: (s, seat) => holdemBoardText(s, seat),
  publicPosition: (s) => holdemPosition(s, HOLDEM_WATCHER),
  publicBoard: (s) => holdemBoardText(s, HOLDEM_WATCHER),
  legalMoves: (s) => holdemLegalMoves(s),
  parse: (s, input) => parseHoldemMove(s, input),
  record: (_m, san) => ({ san }),
  houseBotName: (bot) => HOLDEM_HOUSE_BOTS[bot].name,
  houseBot(bot, seed) {
    const play = HOLDEM_HOUSE_BOTS[bot].create(seededRng(seed));
    return (s, _seat, timeoutMs) => play(s, timeoutMs).notation;
  },
  extraView: (s, seat) => holdemExtraView(s, seat),
  leave: (s, seat) => leaveHoldem(s, seat as HoldemSeat),
  isOut: (s, seat) => holdemOut(s, seat),
};

const liarsdice: GameDef<LiarsDiceState, LiarsDiceMove> = {
  id: "liarsdice",
  name: "Liar's Dice",
  seats: ["p1", "p2"],
  protocol: liarsDiceProtocol,
  hidden: true,
  rules: 'Liar\'s Dice for two: five dice each, rolled in secret every round. Take turns to bid on ALL dice in play: "3x5" says at least three show a five. Ones are wild and count towards every face; a bid on ones counts only ones. Raise with more dice of any face or the same number of a higher face, or send "liar" to challenge the last bid. Both hands are then shown: if the bid holds the challenger loses a die, otherwise the bidder does, and whoever lost opens the next round. Lose all your dice and you lose the match. p1 opens round 1.',
  create: (start) => createLiarsDiceState(start),
  position: (s, seat) => liarsDicePosition(s, seat),
  board: (s, seat) => liarsDiceBoardText(s, seat),
  legalMoves: (s) => liarsDiceLegalMoves(s),
  parse: (s, input) => parseLiarsDiceMove(s, input),
  record: (_m, san) => ({ san }),
  houseBotName: (bot) => LIARSDICE_HOUSE_BOTS[bot].name,
  houseBot(bot, seed) {
    const play = LIARSDICE_HOUSE_BOTS[bot].create(seededRng(seed));
    return (s) => play(s).notation;
  },
  extraView: (s, seat) => liarsDiceExtraView(s, seat),
};

export const GAMES = { chess, tictactoe, connect4, othello, checkers, go, battleship, holdem, liarsdice } as const;
export type GameId = keyof typeof GAMES;
export const GAME_IDS = Object.keys(GAMES) as [GameId, ...GameId[]];

/** How the move list records a seat that left (see `GameDef.leave`). */
export const leftMove = (seat: string) => `${seat} out`;

export function getGame(id: GameId = "chess"): GameDef {
  return GAMES[id] as unknown as GameDef;
}
