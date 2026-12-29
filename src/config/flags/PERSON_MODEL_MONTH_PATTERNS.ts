import type { FlagSpec } from '../flag-spec.js';

// on: the nightly person-model job adds "Over the months" to the call sheet, rebuilt at most weekly from up to 180 days of call summaries, code only (intelligence/person-model/month-patterns.ts); off = no long read, no section.

export const PERSON_MODEL_MONTH_PATTERNS = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6606',
} as const satisfies FlagSpec;
