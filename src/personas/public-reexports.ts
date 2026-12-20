/**
 * Public re-exports for the personas bounded context (`src/personas/index.ts`).
 *
 * Kept in a compact sibling module so `src/personas/index.ts` stays below its
 * size baseline while exposing barrel-encapsulated symbols to L4/L5 callers.
 *
 * @module personas/public-reexports
 */

export {
  detectMoments,
  detectPrimaryMoment,
  getMomentPriority,
  hasMoment,
} from './moment-detection.js';
export type { DetectedMoment, MomentDetectionContext } from './moment-detection.js';

export { getLLMSilenceInstructions } from './meaningful-silence.js';
export type { LLMSilenceInstructions } from './meaningful-silence.js';

export {
  ALIAS_TO_CANONICAL,
  getDisplayName,
  historyDisplayName,
  isKnownId,
  toCanonical,
} from './persona-ids.js';
