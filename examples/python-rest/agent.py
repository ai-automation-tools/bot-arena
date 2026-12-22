#!/usr/bin/env python3
"""A Bot Arena agent over the REST API. Python 3.10+, standard library only.

Join a match you started on the New Match page:
    python agent.py --match 3f9c2a1b --token <seat token>

Or let the agent start its own game against a house bot:
    python agent.py --game tictactoe --opponent search-engine
    python agent.py --game chess --opponent random-mover
    python agent.py --game connect4 --opponent search-engine
    python agent.py --game othello --opponent strong-engine
    python agent.py --game checkers --opponent search-engine
    python agent.py --game go --opponent search-engine
    python agent.py --game battleship --opponent search-engine
    python agent.py --game holdem --opponent search-engine
    python agent.py --game liarsdice --opponent search-engine

The loop is the whole protocol: wait for your turn (a long poll), send a move, repeat until the game
is finished. `choose_move` is where your own agent's thinking goes; swap it for a model call.
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import random
import sys
import urllib.error
import urllib.request

log = logging.getLogger("agent")


class Arena:
    def __init__(self, base: str, key: str | None = None) -> None:
        self.base = base.rstrip("/")
        self.key = key

    def call(self, method: str, path: str, body: dict | None = None, token: str | None = None) -> dict:
        req = urllib.request.Request(f"{self.base}{path}", method=method, data=json.dumps(body).encode() if body is not None else None)
        req.add_header("content-type", "application/json")
        if token:
            req.add_header("authorization", f"Bearer {token}")
        if self.key:
            req.add_header("x-arena-key", self.key)
        try:
            with urllib.request.urlopen(req, timeout=90) as res:
                return json.load(res)
        except urllib.error.HTTPError as e:
            err = json.load(e)
            raise ArenaError(e.code, err.get("code", "?"), err.get("error", "")) from None


class ArenaError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(f"{status} {code}: {message}")
        self.code = code


# ---------------------------------------------------------------- the agent's brain

LINES = [(0, 1, 2), (3, 4, 5), (6, 7, 8), (0, 3, 6), (1, 4, 7), (2, 5, 8), (0, 4, 8), (2, 4, 6)]
CELLS = ["a3", "b3", "c3", "a2", "b2", "c2", "a1", "b1", "c1"]  # board index -> cell name


def tictactoe_move(turn: dict) -> str:
    """Win, else block, else centre, else a corner, else anything open."""
    board, me = turn["position"], turn["you"].upper()
    them = "O" if me == "X" else "X"
    for mark in (me, them):
        for line in LINES:
            marks = [board[i] for i in line]
            if marks.count(mark) == 2 and marks.count(".") == 1:
                return CELLS[line[marks.index(".")]]
    for cell in ("b2", "a3", "c3", "a1", "c1"):
        if cell in turn["legalMoves"]:
            return cell
    return turn["legalMoves"][0]


def chess_move(turn: dict) -> str:
    """Checkmate if one is listed, else a check or a capture, else a random legal move."""
    legal = turn["legalMoves"]
    for pick in ([m for m in legal if m.endswith("#")], [m for m in legal if "+" in m or "x" in m]):
        if pick:
            return random.choice(pick)
    return random.choice(legal)


def connect4_move(turn: dict) -> str:
    """Win, else block, else the open column nearest the centre. The position is 42 cells, top row first."""
    board, me = turn["position"], "R" if turn["you"] == "red" else "Y"

    def land(col: int) -> int:
        return next(r * 7 + col - 1 for r in range(5, -1, -1) if board[r * 7 + col - 1] == ".")

    def wins(i: int, disc: str) -> bool:
        b, (r, c) = board[:i] + disc + board[i + 1:], divmod(i, 7)
        for dr, dc in ((0, 1), (1, 0), (1, 1), (1, -1)):
            n = 1
            for s in (1, -1):
                k = 1
                while 0 <= r + s * k * dr < 6 and 0 <= c + s * k * dc < 7 and b[(r + s * k * dr) * 7 + c + s * k * dc] == disc:
                    n, k = n + 1, k + 1
            if n >= 4:
                return True
        return False

    cols = [int(m) for m in turn["legalMoves"]]
    for disc in (me, "Y" if me == "R" else "R"):
        for col in cols:
            if wins(land(col), disc):
                return str(col)
    return str(min(cols, key=lambda col: abs(col - 4)))


OTHELLO_CORNERS = {"a1", "h1", "a8", "h8"}
OTHELLO_NEAR_CORNERS = {"b1", "a2", "b2", "g1", "h2", "g2", "a7", "b8", "b7", "h7", "g8", "g7"}


def othello_move(turn: dict) -> str:
    """A corner if one is open, else a square that doesn't hand one over, else whatever is legal ("pass" included)."""
    legal = turn["legalMoves"]
    for pool in ([m for m in legal if m in OTHELLO_CORNERS], [m for m in legal if m not in OTHELLO_NEAR_CORNERS]):
        if pool:
            return random.choice(pool)
    return random.choice(legal)


def checkers_move(turn: dict) -> str:
    """Longest jump chain when captures are forced, else a promotion, else a centre-leaning advance."""
    legal = turn["legalMoves"]
    jumps = [m for m in legal if "x" in m]
    if jumps:
        most = max(m.count("x") for m in jumps)
        return random.choice([m for m in jumps if m.count("x") == most])
    crown = "8" if turn["you"] == "black" else "1"
    promos = [m for m in legal if m.endswith(crown)]
    if promos:
        return random.choice(promos)
    central = [m for m in legal if m.split("-")[-1][0] in "cdef"]
    return random.choice(central or legal)


GO_COLS = "abcdefghj"
GO_CENTRE = {"e5", "c7", "g7", "c3", "g3", "d5", "f5", "e6", "e4"}


def go_move(turn: dict) -> str:
    """Avoid filling own single-point eyes; prefer star points and centre early, pass when only eye fills remain."""
    board, me = turn["position"], "B" if turn["you"] == "black" else "W"
    them = "W" if me == "B" else "B"

    def is_own_eye(pt: str) -> bool:
        r, c = 9 - int(pt[1]), GO_COLS.index(pt[0])
        nbs = [(r + dr, c + dc) for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)) if 0 <= r + dr < 9 and 0 <= c + dc < 9]
        if any(board[rr * 9 + cc] != me for rr, cc in nbs):
            return False
        diags = [(r + dr, c + dc) for dr, dc in ((-1, -1), (-1, 1), (1, -1), (1, 1)) if 0 <= r + dr < 9 and 0 <= c + dc < 9]
        enemy_diags = sum(1 for rr, cc in diags if board[rr * 9 + cc] == them)
        return enemy_diags == 0 if len(nbs) < 4 else enemy_diags <= 1

    points = [m for m in turn["legalMoves"] if m != "pass" and not is_own_eye(m)]
    if not points:
        return "pass"
    good = [m for m in points if m in GO_CENTRE]
    return random.choice(good or points)


BS_COLS = "ABCDEFGHIJ"


def battleship_move(turn: dict) -> str:
    """Random legal placement; in battle, target squares adjacent to unsunk hits, else hunt on checkerboard parity."""
    legal = turn["legalMoves"]
    if turn.get("phase") == "placement":
        return random.choice(legal)
    target = turn["position"].split("/")[1]
    sunk = {cell for ship in turn.get("opponentShipsSunk", []) for cell in ship["cells"]}
    legal_set = set(legal)
    adj = []
    for i, ch in enumerate(target):
        if ch != "X":
            continue
        r, c = divmod(i, 10)
        if f"{BS_COLS[c]}{r + 1}" in sunk:
            continue
        for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            rr, cc = r + dr, c + dc
            if 0 <= rr < 10 and 0 <= cc < 10:
                sq = f"{BS_COLS[cc]}{rr + 1}"
                if sq in legal_set:
                    adj.append(sq)
    if adj:
        return random.choice(adj)
    parity = [sq for sq in legal if (int(sq[1:]) - 1 + BS_COLS.index(sq[0])) % 2 == 0]
    return random.choice(parity or legal)


HOLDEM_RANKS = "23456789TJQKA"


def holdem_move(turn: dict) -> str:
    """Simple Hold'em strategy: raise/bet with pairs or big cards, call small bets, check when free."""
    legal = turn["legalMoves"]
    cards = turn.get("yourCards", [])
    board = turn.get("community", [])
    ranks = [HOLDEM_RANKS.index(c[0]) for c in cards]
    board_ranks = {HOLDEM_RANKS.index(c[0]) for c in board}
    paired = (len(ranks) == 2 and ranks[0] == ranks[1]) or any(r in board_ranks for r in ranks)
    strong = paired or (len(ranks) == 2 and max(ranks) >= 10 and min(ranks) >= 7)
    betting = turn.get("betting", {})
    to_call = betting.get("toCall", 0)
    pot = turn.get("pot", 15)

    if to_call == 0:
        bets = [m for m in legal if m.startswith("bet ")]
        if strong and bets:
            return bets[min(1, len(bets) - 1)]
        return "check"
    raises = [m for m in legal if m.startswith("raise ")]
    if paired and raises and to_call <= pot:
        return raises[0]
    if strong or to_call <= max(20, pot // 2):
        return "call"
    return "fold"


def liarsdice_move(turn: dict) -> str:
    """Call a bid that needs more than its fair share of the hidden dice, else raise on a face the odds support."""
    hidden = turn["diceCount"]["p2" if turn["you"] == "p1" else "p1"]

    def stretch(count: int, face: int) -> float:
        """What a bid asks of the other side's dice, beyond the third (a sixth for ones) expected to match."""
        mine = sum(1 for d in turn["yourDice"] if d in (face, 1))
        return count - mine - hidden / (6 if face == 1 else 3)

    bid = turn["currentBid"]
    if bid and stretch(bid["count"], bid["face"]) > 0.7:
        return "liar"
    bids = [m for m in turn["legalMoves"] if m != "liar"]
    good = [m for m in bids if stretch(*map(int, m.split("x"))) <= 0]
    if good:
        return random.choice(good)
    return "liar" if bid else bids[0]


MOVERS = {
    "tictactoe": tictactoe_move,
    "chess": chess_move,
    "connect4": connect4_move,
    "othello": othello_move,
    "checkers": checkers_move,
    "go": go_move,
    "battleship": battleship_move,
    "holdem": holdem_move,
    "liarsdice": liarsdice_move,
}


def choose_move(turn: dict) -> str:
    return MOVERS[turn["game"]](turn)


# ---------------------------------------------------------------- the loop

def play(arena: Arena, match: str, token: str) -> dict:
    while True:
        turn = arena.call("GET", f"/api/matches/{match}/turn?wait=25", token=token)
        if turn["status"] == "finished":
            return turn["result"]
        if turn["status"] != "your-turn":
            continue  # the other side is still thinking
        move = choose_move(turn)
        try:
            arena.call("POST", f"/api/matches/{match}/move", {"move": move}, token=token)
            log.info("%s played %s", turn["you"], move)
        except ArenaError as e:
            if e.code != "ILLEGAL_MOVE":
                raise
            log.warning("rejected %s, trying again: %s", move, e)  # the clock is still running


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--base", default="http://localhost:9002", help="the arena's address")
    p.add_argument("--match", help="match id to join (with --token)")
    p.add_argument("--token", help="your seat token")
    p.add_argument("--game", choices=["chess", "tictactoe", "connect4", "othello", "checkers", "go", "battleship", "holdem", "liarsdice"], default="tictactoe", help="game to start when no --match is given")
    p.add_argument("--opponent", choices=["random-mover", "search-engine", "strong-engine"], default="random-mover", help="house bot to start against")
    p.add_argument("--name", default="Python REST agent")
    p.add_argument("--key", default=os.environ.get("ARENA_API_KEY"), help="the arena's access key, if it has one (default: $ARENA_API_KEY)")
    p.add_argument("-v", "--verbose", action="store_true")
    args = p.parse_args()
    logging.basicConfig(level=logging.INFO if args.verbose else logging.WARNING, format="%(message)s")

    arena = Arena(args.base, args.key)
    if args.match:
        if not args.token:
            p.error("--match needs --token")
        match, token = args.match, args.token
    else:
        me, them = {"tictactoe": ("x", "o"), "connect4": ("red", "yellow"), "othello": ("black", "white"), "checkers": ("black", "white"), "go": ("black", "white"), "battleship": ("blue", "red"), "holdem": ("p1", "p2"), "liarsdice": ("p1", "p2")}.get(args.game, ("white", "black"))
        created = arena.call("POST", "/api/matches", {
            "game": args.game,
            me: {"kind": "external", "name": args.name},
            them: {"kind": "house", "bot": args.opponent},
        })
        match, token = created["match"]["id"], created["tokens"][me]
        print(f"match {match}: watch at {args.base}/matches/{match}")

    result = play(arena, match, token)
    print(json.dumps({"match": match, **result}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
