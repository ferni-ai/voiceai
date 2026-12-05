import type { FlagSpec } from '../flag-spec.js';

// on: a timer alert cut before it was heard is retried with one fixed line, "Your timer just went off.", on English calls, instead of asking Ferni again, whose retry could drift back to the old topic and still count as heard (agents/shared/call-alerts.ts). Off: the retry asks Ferni, as before.
export const CALL_ALERT_RETRY_SAYS_IT = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-05',
  issue: '#4785',
} as const satisfies FlagSpec;
