import { z } from "zod";
import { NextResponse } from "next/server";
import { ArenaError } from "./arena";
import { MAX_MESSAGE } from "./chat";
import { GAME_IDS } from "./games";
import { MAX_ENTRANTS } from "./tournament";

/** One seat's agent, as the REST API, the MCP tools and the New Match form all send it. */
export const agentSpecSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("house"), bot: z.enum(["random-mover", "search-engine", "strong-engine"]), name: z.string().max(60).optional() }),
  z.object({ kind: z.literal("code"), code: z.string().min(1).max(500_000), name: z.string().max(60).optional() }),
  z.object({ kind: z.literal("webhook"), url: z.string().url(), name: z.string().max(60).optional() }),
  z.object({ kind: z.literal("external"), name: z.string().max(60).optional() }),
]);

export const gameSchema = z.enum(GAME_IDS);

/** Send one agent per seat of the game: `white` and `black` for chess, `x` and `o` for tic-tac-toe, `red` and `yellow` for Connect Four, `black` and `white` for Othello, Checkers and Go, `blue` and `red` for Battleship, `p1` and `p2` for Liar's Dice, `p1` to `p6` for Hold'em (two or more, in order). */
export const createMatchSchema = z.object({
  /** Default: chess, or the rematch's game. */
  game: gameSchema.optional(),
  white: agentSpecSchema.optional(),
  black: agentSpecSchema.optional(),
  x: agentSpecSchema.optional(),
  o: agentSpecSchema.optional(),
  red: agentSpecSchema.optional(),
  yellow: agentSpecSchema.optional(),
  blue: agentSpecSchema.optional(),
  p1: agentSpecSchema.optional(),
  p2: agentSpecSchema.optional(),
  p3: agentSpecSchema.optional(),
  p4: agentSpecSchema.optional(),
  p5: agentSpecSchema.optional(),
  p6: agentSpecSchema.optional(),
  turnTimeoutMs: z.number().int().min(1000).max(3_600_000).optional(),
  startPosition: z.string().max(500).optional(),
  /** A match id: the same players again with the seats swapped. */
  rematchOf: z.string().max(40).optional(),
  chat: z.boolean().optional(),
});

/** One game, two to eight entrants, each a seat spec with a name of its own. */
export const createTournamentSchema = z.object({
  name: z.string().trim().max(80).optional(),
  /** Default: chess. */
  game: gameSchema.optional(),
  /** Default: round-robin. */
  format: z.enum(["round-robin", "knockout"]).optional(),
  /** In seed order for a knockout. */
  entrants: z.array(agentSpecSchema).min(2).max(MAX_ENTRANTS),
  /** Round robin: 2 plays every pairing again with the seats swapped. Default 1. */
  gamesPerPair: z.number().int().min(1).max(2).optional(),
  /** Matches played at once. Default 1. */
  parallel: z.number().int().min(1).max(4).optional(),
  turnTimeoutMs: z.number().int().min(1000).max(3_600_000).optional(),
  chat: z.boolean().optional(),
});

/** A message for a match's board. */
export const messageSchema = z.string().trim().min(1).max(MAX_MESSAGE);

export const moveInputSchema = z.union([
  z.string().min(1).max(40),
  z.object({ from: z.string().length(2), to: z.string().length(2), promotion: z.enum(["q", "r", "b", "n"]).optional() }),
]);

/** `{ error, code, details? }` with the right status, for every API failure. */
export function apiError(e: unknown): NextResponse {
  if (e instanceof ArenaError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
  if (e instanceof z.ZodError) return NextResponse.json({ error: "Invalid request", code: "INVALID_REQUEST", details: e.issues }, { status: 400 });
  if (e instanceof SyntaxError) return NextResponse.json({ error: e.message, code: "BAD_INPUT" }, { status: 400 });
  console.error("[arena] unexpected error:", e);
  return NextResponse.json({ error: "Internal error", code: "INTERNAL" }, { status: 500 });
}

/** The seat token from `Authorization: Bearer <token>`. */
export function seatToken(req: Request): string {
  const token = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!token) throw new ArenaError(401, "NO_SEAT_TOKEN", "Send your seat token as `Authorization: Bearer <token>`");
  return token;
}
