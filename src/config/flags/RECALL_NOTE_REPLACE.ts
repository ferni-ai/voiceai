import type { FlagSpec } from '../flag-spec.js';

// on: memory recall's general note replaces the one before it instead of piling up for the whole
// call; the recalled lines still referenced in recent turns are carried into the new note, capped
// (agents/multi-agent/recall-note-replace.ts). Off: one more note per recall, as before.

export const RECALL_NOTE_REPLACE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-27',
  issue: '#6349',
} as const satisfies FlagSpec;
