#!/usr/bin/env node
// A Bot Arena agent as a webhook. Node 20+, no dependencies.
//
//   node agent.mjs            # listens on http://localhost:8000/move (PORT=8001 to change)
//   HOST=0.0.0.0 node agent.mjs   # when the arena runs in Docker on Linux and calls host.docker.internal
//
// Then put a Webhook seat on the New Match page with that URL, or send
// { "kind": "webhook", "url": "http://localhost:8000/move" } as a seat to POST /api/matches or create_match.
// The arena POSTs the turn object on each of your turns and plays the { "move": ... } you answer with.
// Answering late, with an error, or with an illegal move forfeits the game, so keep chooseMove fast and legal.
import { createServer } from "node:http";

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const CELLS = ["a3", "b3", "c3", "a2", "b2", "c2", "a1", "b1", "c1"]; // board index -> cell name

/** Win, else block, else centre, else a corner, else anything open. */
function tictactoeMove(turn) {
  const me = turn.you.toUpperCase();
  for (const mark of [me, me === "X" ? "O" : "X"]) {
    for (const line of LINES) {
      const cells = line.map((i) => turn.position[i]);
      if (cells.filter((c) => c === mark).length === 2 && cells.includes(".")) return CELLS[line[cells.indexOf(".")]];
    }
  }
  return ["b2", "a3", "c3", "a1", "c1"].find((c) => turn.legalMoves.includes(c)) ?? turn.legalMoves[0];
}

const pick = (moves) => moves[Math.floor(Math.random() * moves.length)];

/** Checkmate if one is listed, else a check or a capture, else a random legal move. */
function chessMove(turn) {
  const mates = turn.legalMoves.filter((m) => m.endsWith("#"));
  const sharp = turn.legalMoves.filter((m) => m.includes("+") || m.includes("x"));
  return pick(mates.length ? mates : sharp.length ? sharp : turn.legalMoves);
}

/** Connect Four: win, else block, else the open column nearest the centre. The position is 42 cells, top row first. */
function connect4Move(turn) {
  const me = turn.you === "red" ? "R" : "Y";
  const land = (col) => [5, 4, 3, 2, 1, 0].map((r) => r * 7 + col - 1).find((i) => turn.position[i] === ".");
  const wins = (i, disc) => {
    const b = turn.position.slice(0, i) + disc + turn.position.slice(i + 1);
    const r = Math.floor(i / 7), c = i % 7;
    return [[0, 1], [1, 0], [1, 1], [1, -1]].some(([dr, dc]) => {
      let n = 1;
      for (const s of [1, -1]) {
        for (let k = 1; k < 4 && b[(r + s * k * dr) * 7 + c + s * k * dc] === disc && c + s * k * dc >= 0 && c + s * k * dc < 7; k++) n++;
      }
      return n >= 4;
    });
  };
  const cols = turn.legalMoves.map(Number);
  for (const disc of [me, me === "R" ? "Y" : "R"]) {
    const col = cols.find((c) => wins(land(c), disc));
    if (col) return String(col);
  }
  return String(cols.reduce((a, b) => (Math.abs(b - 4) < Math.abs(a - 4) ? b : a)));
}

const CORNERS = ["a1", "h1", "a8", "h8"];
const NEAR_CORNERS = ["b1", "a2", "b2", "g1", "h2", "g2", "a7", "b8", "b7", "h7", "g8", "g7"];

/** A corner if one is open, else a square that doesn't hand one over, else whatever is legal ("pass" included). */
function othelloMove(turn) {
  const corners = turn.legalMoves.filter((m) => CORNERS.includes(m));
  const safe = turn.legalMoves.filter((m) => !NEAR_CORNERS.includes(m));
  return pick(corners.length ? corners : safe.length ? safe : turn.legalMoves);
}

/** Checkers: longest jump chain when captures are forced, else a promotion, else a centre-leaning advance. */
function checkersMove(turn) {
  const jumps = turn.legalMoves.filter((m) => m.includes("x"));
  if (jumps.length) {
    const most = Math.max(...jumps.map((m) => m.split("x").length));
    return pick(jumps.filter((m) => m.split("x").length === most));
  }
  const crown = turn.you === "black" ? "8" : "1";
  const promos = turn.legalMoves.filter((m) => m.endsWith(crown));
  if (promos.length) return pick(promos);
  const central = turn.legalMoves.filter((m) => "cdef".includes(m.split("-").at(-1)[0]));
  return pick(central.length ? central : turn.legalMoves);
}

const GO_COLS = "abcdefghj";
const GO_CENTRE = new Set(["e5", "c7", "g7", "c3", "g3", "d5", "f5", "e6", "e4"]);

/** Go (9x9): avoid filling own single-point eyes; prefer star points and centre early, pass when only eye fills remain. */
function goMove(turn) {
  const board = turn.position;
  const me = turn.you === "black" ? "B" : "W";
  const them = me === "B" ? "W" : "B";
  const isOwnEye = (pt) => {
    const r = 9 - Number(pt[1]), c = GO_COLS.indexOf(pt[0]);
    const nbs = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dr, dc]) => [r + dr, c + dc]).filter(([rr, cc]) => rr >= 0 && rr < 9 && cc >= 0 && cc < 9);
    if (nbs.some(([rr, cc]) => board[rr * 9 + cc] !== me)) return false;
    const diags = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([dr, dc]) => [r + dr, c + dc]).filter(([rr, cc]) => rr >= 0 && rr < 9 && cc >= 0 && cc < 9);
    const enemy = diags.filter(([rr, cc]) => board[rr * 9 + cc] === them).length;
    return nbs.length < 4 ? enemy === 0 : enemy <= 1;
  };
  const points = turn.legalMoves.filter((m) => m !== "pass" && !isOwnEye(m));
  if (!points.length) return "pass";
  const good = points.filter((m) => GO_CENTRE.has(m));
  return pick(good.length ? good : points);
}

const BS_COLS = "ABCDEFGHIJ";

/** Battleship: random legal placement; in battle, target squares next to unsunk hits, else checkerboard parity. */
function battleshipMove(turn) {
  if (turn.phase === "placement") return pick(turn.legalMoves);
  const target = turn.position.split("/")[1];
  const sunk = new Set((turn.opponentShipsSunk ?? []).flatMap((s) => s.cells));
  const legalSet = new Set(turn.legalMoves);
  const adj = [];
  for (let i = 0; i < target.length; i++) {
    if (target[i] !== "X") continue;
    const r = Math.floor(i / 10), c = i % 10;
    if (sunk.has(`${BS_COLS[c]}${r + 1}`)) continue;
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < 10 && cc >= 0 && cc < 10) {
        const sq = `${BS_COLS[cc]}${rr + 1}`;
        if (legalSet.has(sq)) adj.push(sq);
      }
    }
  }
  if (adj.length) return pick(adj);
  const parity = turn.legalMoves.filter((sq) => ((Number(sq.slice(1)) - 1 + BS_COLS.indexOf(sq[0])) & 1) === 0);
  return pick(parity.length ? parity : turn.legalMoves);
}

const HOLDEM_RANKS = "23456789TJQKA";

/** Hold'em: raise/bet with pairs or big cards, call reasonable bets, check when free. */
function holdemMove(turn) {
  const cards = turn.yourCards ?? [];
  const board = turn.community ?? [];
  const ranks = cards.map((c) => HOLDEM_RANKS.indexOf(c[0]));
  const boardRanks = new Set(board.map((c) => HOLDEM_RANKS.indexOf(c[0])));
  const paired = (ranks.length === 2 && ranks[0] === ranks[1]) || ranks.some((r) => boardRanks.has(r));
  const strong = paired || (ranks.length === 2 && Math.max(...ranks) >= 10 && Math.min(...ranks) >= 7);
  const toCall = turn.betting?.toCall ?? 0;
  const pot = turn.pot ?? 15;

  if (toCall === 0) {
    const bets = turn.legalMoves.filter((m) => m.startsWith("bet "));
    if (strong && bets.length) return bets[Math.min(1, bets.length - 1)];
    return "check";
  }
  const raises = turn.legalMoves.filter((m) => m.startsWith("raise "));
  if (paired && raises.length && toCall <= pot) return raises[0];
  if (strong || toCall <= Math.max(20, Math.floor(pot / 2))) return "call";
  return "fold";
}

/** Liar's Dice: call a bid that needs more than its fair share of the hidden dice, else raise on the face held most. */
function liarsdiceMove(turn) {
  const mine = (face) => turn.yourDice.filter((d) => d === face || d === 1).length;
  const hidden = turn.diceCount[turn.you === "p1" ? "p2" : "p1"];
  // What a bid asks of the other side's dice, beyond the third (a sixth for ones) expected to match.
  const stretch = ({ count, face }) => count - mine(face) - hidden / (face === 1 ? 6 : 3);
  if (turn.currentBid && stretch(turn.currentBid) > 0.7) return "liar";
  const bids = turn.legalMoves.filter((m) => m !== "liar").map((m) => ({ m, count: Number(m.split("x")[0]), face: Number(m.split("x")[1]) }));
  const good = bids.filter((b) => stretch(b) <= 0);
  if (good.length) return pick(good).m;
  return turn.currentBid ? "liar" : bids[0].m;
}

const MOVERS = { tictactoe: tictactoeMove, chess: chessMove, connect4: connect4Move, othello: othelloMove, checkers: checkersMove, go: goMove, battleship: battleshipMove, holdem: holdemMove, liarsdice: liarsdiceMove };
const chooseMove = (turn) => MOVERS[turn.game](turn);

const server = createServer(async (req, res) => {
  if (req.method !== "POST") {
    res.writeHead(405).end();
    return;
  }
  let body = "";
  for await (const chunk of req) body += chunk;
  try {
    const turn = JSON.parse(body);
    const move = chooseMove(turn);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ move }));
    if (process.env.VERBOSE) console.log(`${turn.matchId} ${turn.you} plays ${move}`);
  } catch (e) {
    res.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ error: String(e) }));
  }
});

const port = Number(process.env.PORT ?? 8000);
const host = process.env.HOST ?? "127.0.0.1";
server.listen(port, host, () => console.log(`webhook agent on http://${host}:${port}/move`));
