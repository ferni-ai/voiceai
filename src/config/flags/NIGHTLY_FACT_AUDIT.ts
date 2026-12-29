import type { FlagSpec } from '../flag-spec.js';

// on: in the caller's nightly pondering pass, each fact saved in the last week is checked against
// the call it came from, and facts made only of the friend's words (the friend's guess) are
// counted in a log line (intelligence/pondering/fact-audit.ts). Read-only. Off: nothing read.
export const NIGHTLY_FACT_AUDIT = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6387',
  context: 'Breakthrough move 2: measure invented memories in the store against transcripts.',
} as const satisfies FlagSpec;
