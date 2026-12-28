import type { GameId } from "./arena/games";

/** The files a finished match downloads as, from `GET /api/matches/:id/export?format=<id>`. */
export const EXPORT_FORMATS = [
  { id: "md", label: "Markdown", hint: "Report and move list", type: "text/markdown" },
  { id: "json", label: "JSON", hint: "The full saved match", type: "application/json" },
  { id: "csv", label: "CSV", hint: "One row per move", type: "text/csv" },
  { id: "pgn", label: "PGN", hint: "For chess software", type: "application/x-chess-pgn", game: "chess" },
  { id: "sgf", label: "SGF", hint: "For Go software", type: "application/x-go-sgf", game: "go" },
] as const satisfies readonly { id: string; label: string; hint: string; type: string; game?: GameId }[];

export type ExportFormat = (typeof EXPORT_FORMATS)[number]["id"];

export const formatsFor = (game: GameId) => EXPORT_FORMATS.filter((f) => !("game" in f) || f.game === game);
