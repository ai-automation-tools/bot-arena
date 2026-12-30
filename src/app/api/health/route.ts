import { NextResponse } from "next/server";
import { storageProblem } from "@/lib/arena/arena";

export const dynamic = "force-dynamic";

/**
 * GET /api/health: `{ ok: true, storage: "ok" }` while the server answers. For Docker's healthcheck; needs no key,
 * so it says only whether games can be saved ("unavailable" when not), never where or why: the server log and the
 * error from creating a match (STORAGE_UNAVAILABLE) carry that.
 */
export function GET() {
  return NextResponse.json({ ok: true, storage: storageProblem() ? "unavailable" : "ok" });
}
