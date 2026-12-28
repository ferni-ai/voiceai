import type { FlagSpec } from '../flag-spec.js';

// on: a reply holding a safety line still counts as repeating an earlier reply when its other near sentences carry 8 or more words, so a story told again beside a repeated safety line is reported. Read in agents/personas/cut-reply-guard.ts.
export const REPEAT_REPORT_NARROW_SAFETY = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-06-17',
  issue: '#6300',
} as const satisfies FlagSpec;
