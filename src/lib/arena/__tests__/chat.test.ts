/**
 * @jest-environment node
 *
 * The message board: off by default, who a message is from, its limits, and that it's saved with the match.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { POST, PUT } from "@/app/api/matches/[id]/messages/route";
import { PUT as putSettings } from "@/app/api/settings/route";
import { createMatch, getMatch, postMessage, resign, setChat, waitForTurn } from "../arena";
import { exportMatch } from "../export";
import { getSettings } from "../settings";

let dir: string;
const open: [string, string][] = [];
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arena-chat-"));
  process.env.ARENA_DATA_DIR = dir;
});
afterAll(() => {
  for (const [id, token] of open) try { resign(id, token); } catch { /* already over */ }
  rmSync(dir, { recursive: true, force: true });
});

function start(chat?: boolean) {
  const { match, tokens } = createMatch({ game: "tictactoe", x: { kind: "external", name: "Ann" }, o: { kind: "external", name: "Bob" }, chat });
  open.push([match.id, tokens.x!]);
  return { id: match.id, x: tokens.x!, o: tokens.o! };
}
const req = (method: string, body: unknown, token?: string) =>
  new Request("http://localhost:9002/api", { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("the message board", () => {
  it("is off by default, and then the turn doesn't mention it", async () => {
    const m = start();
    expect(getMatch(m.id)).toMatchObject({ chat: false });
    expect(await waitForTurn(m.id, m.x, 500)).not.toHaveProperty("messages");
    expect(() => postMessage(m.id, "hi", { token: m.x })).toThrow(expect.objectContaining({ code: "CHAT_OFF" }));
  });

  it("follows the arena's setting unless the match says otherwise", async () => {
    expect((await putSettings(req("PUT", { chat: true }))).status).toBe(200);
    expect(getMatch(start().id)!.chat).toBe(true);
    expect(getMatch(start(false).id)!.chat).toBe(false);
    expect((await putSettings(req("PUT", {}))).status).toBe(400);
    writeFileSync(join(dir, "settings.json"), "{ not json");
    expect(getSettings()).toEqual({ chat: false });
  });

  it("shows both players a message, and says which seat or that a spectator wrote it", async () => {
    const m = start(true);
    expect((await POST(req("POST", { text: " good luck ", name: "Mallory" }, m.x), ctx(m.id))).status).toBe(201);
    expect((await POST(req("POST", { text: "hello", name: "Ann" }), ctx(m.id))).status).toBe(201);
    const seen = [expect.objectContaining({ from: "x", name: "Ann", text: "good luck", ply: 0 }), expect.objectContaining({ from: "spectator", name: "Ann", text: "hello" })];
    expect((await waitForTurn(m.id, m.x, 500)).messages).toEqual(seen);
    expect((await waitForTurn(m.id, m.o, 0)).messages).toEqual(seen);
  });

  it("refuses a wrong token, an empty or long message, and a second one at once", async () => {
    const m = start(true);
    expect((await POST(req("POST", { text: "hi" }, "nope"), ctx(m.id))).status).toBe(403);
    expect((await POST(req("POST", { text: "  " }, m.x), ctx(m.id))).status).toBe(400);
    expect((await POST(req("POST", { text: "a".repeat(501) }, m.x), ctx(m.id))).status).toBe(400);
    postMessage(m.id, "one", { token: m.x });
    const again = await POST(req("POST", { text: "two" }, m.x), ctx(m.id));
    expect(again.status).toBe(429);
    expect(await again.json()).toMatchObject({ code: "CHAT_TOO_FAST" });
    expect(postMessage(m.id, "mine", { token: m.o }).from).toBe("o");
  });

  it("can be switched during a match, and is saved with it", async () => {
    const m = start(true);
    postMessage(m.id, "first *move*", { token: m.x });
    expect((await PUT(req("PUT", { enabled: false }), ctx(m.id))).status).toBe(200);
    expect(() => postMessage(m.id, "hi", { token: m.o })).toThrow(expect.objectContaining({ code: "CHAT_OFF" }));
    expect(JSON.parse(readFileSync(join(dir, "live", `${m.id}.json`), "utf8"))).toMatchObject({ chat: false, messages: [{ text: "first *move*" }] });
    setChat(m.id, true);
    resign(m.id, m.x);
    expect(() => postMessage(m.id, "late", { token: m.o })).toThrow(expect.objectContaining({ code: "GAME_OVER" }));
    const saved = JSON.parse(readFileSync(join(dir, "matches", `${m.id}.json`), "utf8"));
    expect(saved.messages).toHaveLength(1);
    expect(exportMatch(saved, "md")).toContain("- **Ann** (x, ply 0): first \\*move\\*");
  });
});
