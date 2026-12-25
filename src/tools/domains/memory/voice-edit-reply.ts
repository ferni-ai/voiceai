/**
 * MEMORY_VOICE_EDIT: what updateMemory tells the model after a spoken correction
 * ("that's wrong, my sister's name is Dana"), so the caller hears what changed.
 *
 * - Replaced: the new detail is read back in a few words, so a misheard correction is
 *   caught on the spot instead of on the next call ("no need to mention it" before).
 * - Quoted nothing exactly, or two facts: nothing was changed, and the saved lines it may
 *   mean (memory/dynamic/near-remembered.ts) are named, so Ferni asks which one and calls
 *   again with that line copied exactly. Ferni never picks one by itself: a guessed match
 *   is how the wrong fact got forgotten before (replace-remembered.ts).
 * - Anything else: null, and updateMemory answers as it does with the flag off.
 *
 * @module tools/domains/memory/voice-edit-reply
 */
import { flagOn, type Env } from '../../../config/env-flag.js';
import type { ReplaceOutcome } from '../../../services/memory/index.js';

/** Read once, when the tool starts (per-caller flags land in process.env: honest-memory.ts). */
export const voiceEditOn = (env: Env = process.env): boolean => flagOn('MEMORY_VOICE_EDIT', env);

const quoted = (lines: readonly string[]): string => lines.map((l) => `"${l}"`).join('; ');

/** The reply with the flag on, or null to answer as the flag-off tool does. */
export function voiceEditReply(done: ReplaceOutcome, updatedFact: string): string | null {
  if (done.kind === 'replaced') {
    return `Updated for next time: "${updatedFact}". Say the new detail back to them in a few words, as about them, so they know you have it right, then carry on.`;
  }
  if (done.kind !== 'no_match' && done.kind !== 'ambiguous') return null;
  if (done.near === undefined || done.near.length === 0) return null;
  const which =
    'Ask them which one they mean, reading it back in plain words, and once they say, call updateMemory again with that line copied exactly as originalFact. Never pick one yourself.';
  return done.kind === 'no_match'
    ? `No saved memory reads exactly like that, so nothing was changed yet. Saved memories it may mean: ${quoted(done.near)}. ${which}`
    : `More than one saved memory reads like that, so nothing was changed yet: ${quoted(done.near)}. ${which}`;
}
