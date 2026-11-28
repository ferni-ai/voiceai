import type { FlagSpec } from '../flag-spec.js';

// on: "and you" that opens a story ("And you know what the thing is?", "and you won't believe") is the caller's own setup, not a question about Ferni, and a short setup line holds his own story (caller-move.ts). Every other "and you" still asks about him. off = every "and you" asks about him.
export const CALLER_SETUP_READ = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-02-23',
  issue: '#3810',
} as const satisfies FlagSpec;
