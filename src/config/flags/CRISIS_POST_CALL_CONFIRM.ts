import type { FlagSpec } from '../flag-spec.js';

// off | on: decouple benign eased/released lone classifier false-positive crisis reads from
// silently discarding post-call memory tasks (after-call-tasks.ts). Live-call crisis replies,
// crisis override ordering, live memoryHeld, and minor/sexual holds remain completely unchanged.
// Confirmed crisis risk (pattern match, 2+ agreeing readers, stood classifier escalation,
// failed/unsettled read timeout, or noteConfirmedRisk) is monotonic and always keeps
// post-call tasks held.
export const CRISIS_POST_CALL_CONFIRM = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4104',
  context:
    'Prevent benign lone false-positive crisis reads that the gate eased/released from discarding post-call memory writes while keeping confirmed crisis and live-call behavior fail-closed.',
} as const satisfies FlagSpec;
