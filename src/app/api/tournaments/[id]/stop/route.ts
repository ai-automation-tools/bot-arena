import { NextResponse } from "next/server";
import { apiError } from "@/lib/arena/schema";
import { stopTournament } from "@/lib/arena/tournament";

export const dynamic = "force-dynamic";

/** POST /api/tournaments/:id/stop: starts no more matches. The ones being played go on. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    return NextResponse.json(stopTournament((await params).id));
  } catch (e) {
    return apiError(e);
  }
}
