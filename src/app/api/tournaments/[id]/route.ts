import { NextResponse } from "next/server";
import { apiError } from "@/lib/arena/schema";
import { getTournament } from "@/lib/arena/tournament";

export const dynamic = "force-dynamic";

/** GET /api/tournaments/:id: standings, pairings and match ids. No tokens. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    return NextResponse.json(getTournament((await params).id));
  } catch (e) {
    return apiError(e);
  }
}
