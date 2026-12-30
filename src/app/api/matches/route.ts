import { NextResponse } from "next/server";
import { checkCodeBots, createMatch, listMatches } from "@/lib/arena/arena";
import { apiError, createMatchSchema } from "@/lib/arena/schema";

export const dynamic = "force-dynamic";

/** GET /api/matches: every live and saved match, newest first. */
export function GET() {
  return NextResponse.json({ matches: listMatches() });
}

/**
 * POST /api/matches: `{ game?, <seat>: agent, ..., turnTimeoutMs? }`: `white`/`black` for chess (the default), `x`/`o` for `"tictactoe"`, `red`/`yellow` for `"connect4"`, `black`/`white` for `"othello"`, `"checkers"` and `"go"`, `blue`/`red` for `"battleship"`, `p1`/`p2` for `"liarsdice"`, `p1` to `p6` (two or more, in order) for `"holdem"`.
 * `startPosition` starts from a FEN or that game's position; `rematchOf: <match id>` plays a match again with the seats swapped.
 * Returns the match and a token for each `external` seat; give each token to the agent that plays it.
 */
export async function POST(req: Request) {
  try {
    const input = createMatchSchema.parse(await req.json());
    await checkCodeBots(input);
    return NextResponse.json(createMatch(input), { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}
