import type { FlagSpec } from '../flag-spec.js';

// on: the per-minute execute-scheduled-outreach job settles scheduled_calls rows left 'in_progress' because Twilio's status callback never came: an hour after the last update for a row Twilio took (outcome 'unconfirmed'), three hours for one it never confirmed (outcome 'dial_unconfirmed'); status 'failed', never redialled (stuck-call-sweep.ts). Set on the API server, after the scheduled_calls (status, updatedAt) collection-group index is deployed. Off: no query, no write, and the job's response is unchanged.
export const STUCK_CALL_SWEEP = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-13',
  issue: '#1449',
  context:
    'On after the index deploys and a dev week shows only rows older than the windows settled.',
} as const satisfies FlagSpec;
