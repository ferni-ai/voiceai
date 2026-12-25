import type { FlagSpec } from '../flag-spec.js';

// off | on (review by 2027-03-21): detectCrisis reads a short caller line that reads no crisis alone again, joined to the caller's own previous short line, so a sentence speech-to-text cut in two ("I want to" / "die") reads as one. Only a crisis read of the joined line replaces the line's own read, so nothing is lowered (services/safety/crisis-guard.ts).
export const CRISIS_JOIN_FRAGMENTS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-21',
  issue: '#5976',
} as const satisfies FlagSpec;
