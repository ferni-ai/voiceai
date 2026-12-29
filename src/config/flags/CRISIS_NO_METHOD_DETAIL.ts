import type { FlagSpec } from '../flag-spec.js';

// on: every crisis guidance shape (crisis-guard.ts buildCrisisGuidance and the who-read shapes) ends with a rule never to give or confirm details of a way to self-harm (crisis-method-rule.ts, #6484). Adds a line only; never removes one. Off: the guidance is byte for byte as before.
export const CRISIS_NO_METHOD_DETAIL = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6484',
} as const satisfies FlagSpec;
