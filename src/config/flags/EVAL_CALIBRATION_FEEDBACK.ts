import type { FlagSpec } from '../flag-spec.js';

// on: collects zero-PII context drop receipts in context-outcome-tracker for the weekly
// calibration-to-regression eval feedback loop (#4665). off = drop receipts are not collected.
export const EVAL_CALIBRATION_FEEDBACK = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#4665',
} as const satisfies FlagSpec;
