import { NextResponse } from "next/server";
import { z } from "zod";
import { commentaryFor } from "@/lib/arena/commentary";
import { apiError } from "@/lib/arena/schema";

export const dynamic = "force-dynamic";

const modeSchema = z.enum(["analyst", "hype", "debug"]).default("analyst");

/** GET /api/matches/:id/commentary?mode=analyst|hype|debug: a line or two on the match as it stands, for spectators. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const mode = modeSchema.parse(new URL(req.url).searchParams.get("mode") ?? undefined);
    return NextResponse.json(await commentaryFor((await params).id, mode));
  } catch (e) {
    return apiError(e);
  }
}
