import type { FlagSpec } from '../flag-spec.js';

// on: Ontology-backed inside-joke ledger (laugh-verified capture, 72h cool-off, max 1/3 calls, 3-touch/2-miss auto-retire) and Petty-Detail Winks in quirk-note.ts with strict solo_verified_owner audience guard. Off: byte-identical quirk-note baseline.
export const INSIDE_JOKE_CALLBACKS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
} as const satisfies FlagSpec;
