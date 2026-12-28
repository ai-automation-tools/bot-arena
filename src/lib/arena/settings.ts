import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

/** Arena-wide settings, kept in `settings.json` next to the saved matches. */
export const settingsSchema = z.object({
  /** Whether a new match gets a message board when its creator doesn't say. */
  chat: z.boolean().default(false),
});
export type ArenaSettings = z.infer<typeof settingsSchema>;

const dir = () => process.env.ARENA_DATA_DIR || ".arena";

/** The saved settings, or the defaults when there are none (or the file doesn't parse). */
export function getSettings(): ArenaSettings {
  try {
    return settingsSchema.parse(JSON.parse(readFileSync(join(dir(), "settings.json"), "utf8")));
  } catch {
    return settingsSchema.parse({});
  }
}

export function saveSettings(settings: ArenaSettings): ArenaSettings {
  mkdirSync(dir(), { recursive: true });
  const file = join(dir(), "settings.json");
  writeFileSync(`${file}.tmp`, JSON.stringify(settings, null, 2));
  renameSync(`${file}.tmp`, file);
  return settings;
}
