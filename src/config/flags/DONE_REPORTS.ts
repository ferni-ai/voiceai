import type { FlagSpec } from '../flag-spec.js';

// On: when something Ferni did for a person finishes, he tells them once (services/owner-reports, sent by
// services/outreach/owner-report-senders.ts: a text when it needs them and CALL_RESULT_TEXT is on, else a push; quiet
// hours hold both) and keeps the report in bogle_users/{uid}/owner_reports for the app and the daily note. Read per
// person (cohorts). Off: nothing is stored or sent.
export const DONE_REPORTS = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-12',
  issue: '#5173',
} as const satisfies FlagSpec;
