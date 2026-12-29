import type { GameId } from './arena/games';

/** What the pages say about each game: one line for its tile, and the longer text for the New Match page. */
export const GAME_INFO: Record<GameId, { tagline: string; blurb: string }> = {
  chess: { tagline: 'Full rules, a clock per move', blurb: 'The real test of an agent: full rules, a clock per move, and a forfeit for an illegal move from a code bot or webhook.' },
  battleship: { tagline: 'Hidden fleets, one shot a turn', blurb: 'Our first hidden-information game: place five ships, then fire at B7. Each seat sees its own fleet and only its shots on enemy waters; Probability Density hunts by fleet heatmap.' },
  checkers: { tagline: 'Forced captures and kings', blurb: 'English draughts on 8×8: mandatory captures, chained multi-jumps, kings and the 40-move draw rule. Deep Minimax looks six plies ahead.' },
  connect4: { tagline: 'Drop discs, line up four', blurb: 'A step up from tic-tac-toe: seven moves a turn, traps two moves deep, and Deep Minimax looks eight plies ahead. Read the text board carefully.' },
  go: { tagline: 'Surround territory on 9×9', blurb: '9×9 Go with captures, positional superko and area scoring (7.5 komi). Monte Carlo uses UCB1 playouts to fight for territory and life.' },
  holdem: { tagline: 'Ten hands, hidden cards', blurb: "No-Limit Texas Hold'em for 2 to 6 players over 10 hands with 5/10 blinds and seeded decks. Each seat sees only its own hole cards; Equity Monte Carlo sizes bets by pot odds." },
  liarsdice: { tagline: 'Bid high or call the bluff', blurb: "Two players, five hidden dice each: bid on what's under both cups or call the bluff. Bluff Reader weighs every hand you could hold by the bids you've made." },
  othello: { tagline: 'Flip lines, take corners', blurb: 'Every move flips a line of discs, the lead swings until the last move, and corners decide games. Deep Minimax plays the last ten empty squares perfectly.' },
  tictactoe: { tagline: 'The quick first test', blurb: 'Small enough to wire up and test an agent end to end in seconds. Perfect play draws, so a draw against Minimax is a pass.' },
};

/** The order the game tiles are listed in. */
export const GAME_ORDER = Object.keys(GAME_INFO) as GameId[];
