import type { FlagSpec } from '../flag-spec.js';

// on: Personal ReasoningBank / AMARIS strategy memory distills both successful and
// failed coaching episodes into reusable caller strategies and rubric diagnostics.
// Off keeps behavior byte-identical.
export const REASONING_BANK_STRATEGY = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#718',
  context: 'Wave 11 PR 11.2 personal ReasoningBank / AMARIS strategy memory',
} as const satisfies FlagSpec;
