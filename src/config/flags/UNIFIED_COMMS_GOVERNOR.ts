import type { FlagSpec } from '../flag-spec.js';

// Gate proactive sends through cross-channel CommsGovernor and comms_ledger (read in comms-governor-runtime.ts)
export const UNIFIED_COMMS_GOVERNOR = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#3541',
  context:
    'PR C1.1 cross-channel frequency caps, topic backoff, unified quiet hours and focus holds',
} as const satisfies FlagSpec;
