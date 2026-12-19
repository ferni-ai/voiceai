import type { FlagSpec } from '../flag-spec.js';

// off | on: a lone imminent read of a cut-off relay ("If you call my dad, tell him", nothing passed on yet) on a call with no risk gets the soft check, like a plain goodbye (crisis-lone-imminent.ts, crisis-unfinished-relay.ts). Prod 2026-12-08: the 988 script on exactly this clipped line.
export const CRISIS_UNFINISHED_RELAY = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-08',
  issue: '#2469',
} as const satisfies FlagSpec;
