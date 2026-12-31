import type { FlagSpec } from '../flag-spec.js';

// on: the outgoing persona's handover is one short line written for the moment ("Here's Peter for that mortgage."), not one of three stock lines per pair; a hard moment keeps its fixed plain line and never waits, and a late or stock-sounding line falls back to "Here's Peter." (agents/multi-agent/handoff-own-words.ts). Read at each handoff.
export const HANDOFF_OWN_WORDS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-06-20',
  issue: '#6339',
} as const satisfies FlagSpec;
