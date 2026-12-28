import { NextResponse } from "next/server";
import { z } from "zod";
import { postMessage, setChat } from "@/lib/arena/arena";
import { apiError, messageSchema, seatToken } from "@/lib/arena/schema";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** POST /api/matches/:id/messages `{ text, name? }`: a player with its Bearer seat token, or a spectator without one. */
export async function POST(req: Request, { params }: Ctx) {
  try {
    const token = req.headers.has("authorization") ? seatToken(req) : undefined;
    const { text, name } = z.object({ text: messageSchema, name: z.string().trim().max(60).optional() }).parse(await req.json());
    return NextResponse.json(postMessage((await params).id, text, { token, name }), { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}

/** PUT /api/matches/:id/messages `{ enabled }`: turns a live match's message board on or off. What was posted stays. */
export async function PUT(req: Request, { params }: Ctx) {
  try {
    const { enabled } = z.object({ enabled: z.boolean() }).parse(await req.json());
    return NextResponse.json({ chat: setChat((await params).id, enabled) });
  } catch (e) {
    return apiError(e);
  }
}
