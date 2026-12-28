/** Limits and shape of a match's message board. No server imports: the page uses them too. */
export const MAX_MESSAGE = 500;
export const MAX_MESSAGES = 500;
/** Messages a player is shown with its turn: the latest ones. */
export const TURN_MESSAGES = 10;
/** One sender may post this often. */
export const MESSAGE_GAP_MS = 1000;

export interface ChatMessage {
  at: string;
  /** The seat that wrote it, or "spectator". Set by the arena, so a spectator can't pose as a player. */
  from: string;
  /** Display name: whatever the writer or the match creator typed. */
  name: string;
  text: string;
  /** Moves played when it was posted. */
  ply: number;
}
