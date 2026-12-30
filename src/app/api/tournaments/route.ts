import { NextResponse } from "next/server";
import { apiError, createTournamentSchema } from "@/lib/arena/schema";
import { checkCodeBots } from "@/lib/arena/arena";
import { byName, createTournament, listTournaments } from "@/lib/arena/tournament";

export const dynamic = "force-dynamic";

/** GET /api/tournaments: every tournament, newest first. */
export function GET() {
  return NextResponse.json({ tournaments: listTournaments() });
}

/**
 * POST /api/tournaments: `{ entrants: [agent, ...], game?, format?, name?, gamesPerPair?, parallel?, turnTimeoutMs?, chat? }`.
 * Returns the tournament and a token for each `external` entrant, by name.
 */
export async function POST(req: Request) {
  try {
    const input = createTournamentSchema.parse(await req.json());
    await checkCodeBots(byName(input.entrants));
    return NextResponse.json(createTournament(input), { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}
