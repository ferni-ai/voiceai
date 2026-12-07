import type { FlagSpec } from '../flag-spec.js';

// on: a timer alert cut before it was heard is retried with one fixed line on English calls ("Your pasta timer just went off.", or "Your timer just went off." with no label), instead of asking Ferni again, whose retry could drift back to the old topic and still count as heard. If the line can't be said (say throws or gives no speech handle), Ferni is asked, as with the flag off (agents/shared/call-alerts.ts). Off: the retry asks Ferni, as before.
export const CALL_ALERT_RETRY_SAYS_IT = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-05',
  issue: '#4785',
} as const satisfies FlagSpec;
