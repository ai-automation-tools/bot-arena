/**
 * @jest-environment node
 *
 * A data folder that can't be written: new matches and tournaments are refused with a reason that names the
 * folder, instead of being played and then lost at the next start.
 */
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GET as health } from "../../../app/api/health/route";
import { ArenaError, createMatch, listMatches, storageProblem } from "../arena";
import { createTournament } from "../tournament";

let dir: string;
let logged: jest.SpyInstance;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "arena-storage-"));
  writeFileSync(join(dir, "a-file"), "not a folder");
  logged = jest.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => {
  logged.mockRestore();
  rmSync(dir, { recursive: true, force: true });
});

const house = { kind: "house", bot: "random-mover" } as const;
const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e as ArenaError;
  }
  throw new Error("it wasn't refused");
};

describe("with ARENA_DATA_DIR pointing at a file", () => {
  beforeAll(() => {
    process.env.ARENA_DATA_DIR = join(dir, "a-file");
  });

  it("refuses a new match with 503 STORAGE_UNAVAILABLE and names the folder", () => {
    const e = refusal(() => createMatch({ game: "tictactoe", x: house, o: house }));
    expect(e).toBeInstanceOf(ArenaError);
    expect(e).toMatchObject({ status: 503, code: "STORAGE_UNAVAILABLE" });
    expect(e.message).toContain(join(dir, "a-file"));
    expect(e.message).toContain("ARENA_DATA_DIR");
    expect(listMatches()).toEqual([]); // nothing was started
  });

  it("refuses a new tournament the same way", () => {
    expect(refusal(() => createTournament({ game: "tictactoe", entrants: [{ ...house, name: "A" }, { ...house, name: "B" }] }))).toMatchObject({ status: 503, code: "STORAGE_UNAVAILABLE" });
  });

  it("says so on /api/health without saying where, and in the log once", async () => {
    expect(await health().json()).toEqual({ ok: true, storage: "unavailable" });
    storageProblem();
    expect(logged.mock.calls.filter((c) => String(c[0]).includes("can't be saved"))).toHaveLength(1);
  });
});

describe("with a folder it can write to", () => {
  beforeAll(() => {
    process.env.ARENA_DATA_DIR = join(dir, "games");
  });

  it("notices the change at once, starts matches, and leaves no probe file behind", async () => {
    expect(storageProblem()).toBeNull();
    expect(await health().json()).toEqual({ ok: true, storage: "ok" });
    const { match } = createMatch({ game: "tictactoe", x: { kind: "external" }, o: { kind: "external" } });
    expect(match.status).toBe("in-progress");
    expect(readdirSync(join(dir, "games", "live")).filter((f) => f.startsWith(".write-test"))).toEqual([]);
  });
});
