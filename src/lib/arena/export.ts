import { Chess } from "chess";
import { goScore } from "../protocols/go";
import type { ExportFormat } from "../export-formats";
import type { MatchSummary } from "./arena";
import { getGame, leftMove } from "./games";
import { buildReport, headline } from "./report";

/** A finished match as a file. Player names are whatever the match creator typed, so each format escapes them. */
export function exportMatch(m: MatchSummary, format: ExportFormat): string {
  switch (format) {
    case "md": return toMarkdown(m);
    case "json": return `${JSON.stringify(m, null, 2)}\n`;
    case "csv": return toCsv(m);
    case "pgn": return toPgn(m);
    case "sgf": return toSgf(m);
  }
}

/** Replays the match for who played each move (turns don't alternate in every game) and the final board. */
function replay(m: MatchSummary) {
  const game = getGame(m.game);
  let state = game.create(m.startPosition);
  const moves = m.moves.map(({ san, ms }) => {
    const left = game.leave && Object.keys(m.players).find((s) => san === leftMove(s));
    if (left) {
      state = game.leave!(state, left);
      return { seat: left, san, ms };
    }
    const seat = game.protocol.getNextPlayer(state, "");
    const parsed = game.parse(state, san);
    if ("error" in parsed) throw new Error(`saved move ${san} no longer replays: ${parsed.error}`);
    state = game.protocol.applyMove(state, parsed.move, seat);
    return { seat, san, ms };
  });
  return { moves, board: game.board(state) };
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const secs = (ms: number | null | undefined) => (ms == null ? "" : (ms / 1000).toFixed(2));

function toMarkdown(m: MatchSummary): string {
  const md = (s: string) => oneLine(s).replace(/[\\`*_{}[\]<>|#~]/g, "\\$&");
  const r = buildReport(m);
  const { moves, board } = replay(m);
  const timed = moves.some((x) => x.ms != null);
  return [
    `# ${r.game}: ${r.seats.map((s) => md(s.name)).join(" vs ")}`,
    "",
    `**${md(r.headline)}** after ${r.plies} ${r.plies === 1 ? "ply" : "plies"}.`,
    "",
    `- Match: \`${m.id}\``,
    `- Played: ${m.createdAt}`,
    ...(r.durationMs != null ? [`- Length: ${secs(r.durationMs)} s`] : []),
    `- Clock: ${m.turnTimeoutMs / 1000} s per move`,
    "",
    "## Players",
    "",
    "| Seat | Name | Kind | Moves | Average (s) | Slowest (s) | Timeouts | Rejected | Forfeits |",
    "|:---|:---|:---|---:|---:|---:|---:|---:|---:|",
    ...r.seats.map((s) => `| ${s.seat} | ${md(s.name)}${s.won ? " (winner)" : ""} | ${s.kind} | ${s.stats?.moves ?? ""} | ${secs(s.avgMs)} | ${secs(s.stats?.maxMs)} | ${s.stats?.timeouts ?? ""} | ${s.stats?.rejected ?? ""} | ${s.stats?.forfeits ?? ""} |`),
    "",
    "## Final board",
    "",
    "```text",
    board,
    "```",
    "",
    "## Moves",
    "",
    `| # | Seat | Move |${timed ? " Time (s) |" : ""}`,
    `|---:|:---|:---|${timed ? "---:|" : ""}`,
    ...moves.map((x, i) => `| ${i + 1} | ${x.seat} | ${md(x.san)} |${timed ? ` ${secs(x.ms)} |` : ""}`),
    "",
    ...(m.messages?.length ? ["## Messages", "", ...m.messages.map((x) => `- **${md(x.name)}** (${x.from}, ply ${x.ply}): ${md(x.text)}`), ""] : []),
  ].join("\n");
}

function toCsv(m: MatchSummary): string {
  // A leading =, +, - or @ would run as a formula when a spreadsheet opens the file.
  const cell = (v: string | number) => {
    const s = oneLine(String(v)).replace(/^[=+\-@]/, "'$&");
    return /[",]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const rows = replay(m).moves.map((x, i) => [i + 1, x.seat, m.players[x.seat].name, x.san, secs(x.ms)]);
  return [["ply", "seat", "player", "move", "seconds"], ...rows].map((row) => `${row.map(cell).join(",")}\r\n`).join("");
}

function toPgn(m: MatchSummary): string {
  const tag = (s: string) => oneLine(s).replaceAll("\\", "/").replaceAll('"', "'");
  const winner = m.result?.winner;
  const result = winner === "white" ? "1-0" : winner === "black" ? "0-1" : m.result && m.result.reason !== "Maximum turn limit reached" ? "1/2-1/2" : "*";
  const game = new Chess(m.startPosition);
  const tags = {
    Event: "Bot Arena match", Site: "Bot Arena", Date: m.createdAt.slice(0, 10).replaceAll("-", "."), Round: "-",
    White: m.players.white.name, Black: m.players.black.name, Result: result, Termination: headline(m),
  };
  for (const [k, v] of Object.entries(tags)) game.setHeader(k, tag(v));
  for (const { san } of m.moves) game.move(san);
  return `${game.pgn({ maxWidth: 80 })}\n`;
}

function toSgf(m: MatchSummary): string {
  const text = (s: string) => oneLine(s).replace(/[\\\]]/g, "\\$&");
  const { moves } = replay(m);
  const reason = m.result?.reason ?? "";
  const side = m.result?.winner === "black" ? "B" : m.result?.winner === "white" ? "W" : null;
  let score = "";
  if (reason.startsWith("area score")) {
    const { black, white } = goScore(m.position);
    score = String(Math.abs(black - white));
  } else if (reason === "resignation") score = "R";
  else if (reason.startsWith("Bot error: timeout")) score = "T";
  else if (side) score = "F";
  // SGF counts columns without skipping i, and rows from the top.
  const point = (san: string) => (san === "pass" ? "" : "abcdefghi"["abcdefghj".indexOf(san[0])] + "abcdefghi"[9 - Number(san[1])]);
  const head = `GM[1]FF[4]CA[UTF-8]AP[Bot Arena]SZ[9]KM[7.5]RU[Chinese]PB[${text(m.players.black.name)}]PW[${text(m.players.white.name)}]DT[${m.createdAt.slice(0, 10)}]RE[${side ? `${side}+${score}` : "Void"}]`;
  return `(;${head}\n${moves.map((x) => `;${x.seat === "black" ? "B" : "W"}[${point(x.san)}]`).join("")})\n`;
}
