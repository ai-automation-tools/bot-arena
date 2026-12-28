import { NextResponse } from "next/server";
import { apiError } from "@/lib/arena/schema";
import { getSettings, saveSettings, settingsSchema } from "@/lib/arena/settings";

export const dynamic = "force-dynamic";

/** GET /api/settings: the arena-wide settings. */
export function GET() {
  return NextResponse.json(getSettings());
}

/** PUT /api/settings `{ "chat": true }`: whether new matches get a message board by default. */
export async function PUT(req: Request) {
  try {
    return NextResponse.json(saveSettings(settingsSchema.required().parse(await req.json())));
  } catch (e) {
    return apiError(e);
  }
}
