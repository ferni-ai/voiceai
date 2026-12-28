import type { FlagSpec } from '../flag-spec.js';

// on: enables multi-horizon (24h/72h/7d) advice outcome attribution and nightly per-user
// Brier/BSS/ECE + HumanAgencyIndex calibration snapshots during memory maintenance.
// off: zero extra Firestore reads and byte-identical memory maintenance behavior.
export const SENTIENT_NIGHTLY_CALIBRATION = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-04-30',
  issue: '#5487',
  context:
    'Sentient Track 3: multi-horizon (24h/72h/7d) prediction/outcome attribution and nightly Brier/BSS/ECE + agency calibration loop.',
} as const satisfies FlagSpec;
