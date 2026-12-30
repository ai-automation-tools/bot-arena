import { aiShoutcaster, commentaryModel, templateCommentary, type AiShoutcasterInput } from "@/ai/flows/ai-shoutcaster";
import { ArenaError, getMatch, spectatorBoard, type MatchSummary } from "./arena";
import { getGame } from "./games";
import { describeResult } from "./result-text";

/**
 * Commentary on a match for the people watching it. The match page asks for it, so a model is only called
 * for a match someone has open, and at most once per GAP_MS however many are watching.
 * It sees the spectator's board, both sides' secrets included (except a live Hold'em game's hole cards, which no
 * watcher sees): never put it in anything a seat reads.
 */
export type CommentaryMode = AiShoutcasterInput["commentaryMode"];
export interface Commentary {
  commentary: string;
  source: "ai" | "template";
  /** Moves played when it was written. */
  ply: number;
  /** Why it's the template although a key is set. */
  note?: string;
}

export const GAP_MS = 10_000;
/** After a failed call: a wrong key or a server that's down won't be fixed in ten seconds. */
export const BACKOFF_MS = 60_000;
const MAX_ENTRIES = 200;

/** Per match and mode. */
interface Entry {
  /** The position last commented on, so a slow move doesn't buy a second comment on the same board. */
  stamp?: string;
  notBefore: number;
  last?: Commentary;
  inflight?: Promise<void>;
}
const entries = new Map<string, Entry>();

export async function commentaryFor(id: string, mode: CommentaryMode): Promise<Commentary> {
  let match = find(id);
  if (!commentaryModel()) {
    return template(match, mode, process.env.ARENA_COMMENTARY_KEY ? "ARENA_COMMENTARY_KEY is set, but ARENA_COMMENTARY_MODEL isn't." : undefined);
  }
  const key = `${id}:${mode}`;
  let entry = entries.get(key);
  if (!entry) {
    // Opening an old match never calls the model; one that was commented on live gets its closing line.
    if (match.status !== "in-progress") return template(match, mode);
    entry = { notBefore: 0 };
    entries.set(key, entry);
    if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
  }
  while (entry.inflight) {
    await entry.inflight;
    match = find(id);
  }
  const over = match.status !== "in-progress";
  const stamp = `${match.status}:${match.moves.length}`;
  if (entry.stamp !== stamp && (over || Date.now() >= entry.notBefore)) {
    entry.stamp = stamp;
    entry.inflight = write(entry, match, mode);
    await entry.inflight;
  }
  return entry.last ?? template(match, mode);
}

/** Never rejects: a failed call leaves the template and the reason. */
async function write(entry: Entry, match: MatchSummary, mode: CommentaryMode) {
  let gap = GAP_MS;
  try {
    const { commentary } = await aiShoutcaster(describe(match, mode));
    entry.last = { commentary, source: "ai", ply: match.moves.length };
  } catch (e) {
    gap = BACKOFF_MS;
    // The provider's message can quote part of the key, so it goes to the server's log, not the page.
    console.error(`[arena] commentary on ${match.id} failed:`, (e as Error).message);
    const status = (e as { status?: number }).status;
    entry.last = template(match, mode, `The commentary model didn't answer${status ? ` (HTTP ${status})` : ""}; the server's log says why.`);
  } finally {
    entry.notBefore = Date.now() + gap;
    entry.inflight = undefined;
  }
}

function find(id: string): MatchSummary {
  const match = getMatch(id);
  if (!match) throw new ArenaError(404, "MATCH_NOT_FOUND", `No match ${id}`);
  return match;
}

const template = (match: MatchSummary, mode: CommentaryMode, note?: string): Commentary => ({
  ...templateCommentary(describe(match, mode)),
  source: "template",
  ply: match.moves.length,
  ...(note ? { note } : {}),
});

function describe(match: MatchSummary, commentaryMode: CommentaryMode): AiShoutcasterInput {
  // Names are whatever the match creator typed: one line each, so none can pose as a line of the state.
  const who = (seat: string) => `${match.players[seat]?.name.replace(/\s+/g, " ").trim() ?? "?"} (${seat})`;
  const { moves, result } = match;
  const board = spectatorBoard(match.id);
  return {
    commentaryMode,
    gameState: [
      `Game: ${getGame(match.game).name}`,
      `Players: ${Object.keys(match.players).map(who).join(", ")}`,
      ...(match.game === "chess" ? [`FEN: ${match.position}`] : []),
      ...(board ? [board] : []),
      result ? `Result: ${describeResult(result, who)}` : `${who(match.toMove)} to move${match.game === "chess" && moves.at(-1)?.san.endsWith("+") ? " - CHECK!" : ""}`,
      `Moves played: ${moves.length}`,
    ].join("\n"),
    eventLog: moves.slice(-12).map((m, i) => `ply ${Math.max(0, moves.length - 12) + i + 1}: ${m.san}`).join("\n"),
  };
}
