import type { FlagSpec } from '../flag-spec.js';

// off | on (#2419): a call whose only crisis risk is classifier reads that gave no verdict (a timeout or an error) loses that risk when a later read comes back a clean none, so one slow read no longer holds every endCall and the farewell watcher for 6 hours. A pattern match, the script, or a read that found risk keeps the call's risk as before; a read in flight still holds. Off: as before. Read from process.env (safety/crisis-call-risk.ts trackCrisisRead).
export const CRISIS_NO_VERDICT_LIFTS_ON_CLEAN = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#2419',
} as const satisfies FlagSpec;
