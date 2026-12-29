import { NextResponse } from "next/server";
import { apiError, seatToken } from "@/lib/arena/schema";
import { nextMatch } from "@/lib/arena/tournament";

export const dynamic = "force-dynamic";

/**
 * GET /api/tournaments/:id/next?wait=25 with `Authorization: Bearer <tournament token>`.
 * Holds the request until your next match is on or you have none left (up to `wait` seconds, max 60).
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const wait = Number(new URL(req.url).searchParams.get("wait") ?? 25);
    return NextResponse.json(await nextMatch((await params).id, seatToken(req), (Number.isFinite(wait) ? wait : 25) * 1000));
  } catch (e) {
    return apiError(e);
  }
}
