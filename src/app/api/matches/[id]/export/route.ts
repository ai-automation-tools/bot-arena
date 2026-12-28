import { ArenaError, getMatch } from "@/lib/arena/arena";
import { exportMatch } from "@/lib/arena/export";
import { apiError } from "@/lib/arena/schema";
import { formatsFor } from "@/lib/export-formats";

export const dynamic = "force-dynamic";

/** GET /api/matches/:id/export?format=md|json|csv|pgn|sgf: a finished match as a file. PGN is chess only, SGF is Go only. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const match = getMatch((await params).id);
    if (!match) throw new ArenaError(404, "MATCH_NOT_FOUND", "Match not found");
    const formats = formatsFor(match.game);
    const asked = new URL(req.url).searchParams.get("format");
    const format = formats.find((f) => f.id === asked);
    if (!format) throw new ArenaError(400, "UNKNOWN_FORMAT", `Pick a format for this ${match.game} match: ${formats.map((f) => f.id).join(", ")}`);
    if (match.status === "in-progress") throw new ArenaError(409, "MATCH_NOT_FINISHED", "A match can be downloaded once it ends");
    return new Response(exportMatch(match, format.id), {
      headers: {
        "content-type": `${format.type}; charset=utf-8`,
        "content-disposition": `attachment; filename="${match.game}-${match.id.replace(/[^\w-]/g, "")}.${format.id}"`,
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
