import type { FlagSpec } from '../flag-spec.js';

// off | on (#6051): conversations and days together also count calls from before the call record began
// (Oct 2026), which left only a summary, so Our story stops saying "73 days" to someone who first called a year ago.
export const SESSIONS_BEFORE_CALL_RECORD = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6051',
} as const satisfies FlagSpec;
