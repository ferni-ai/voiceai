import type { FlagSpec } from '../flag-spec.js';

// On: enables the 3-cadence Dreaming Engine (Micro-Dream, Deep Nightly Dream, Weekly Schema & Life-Arc Dream) under src/intelligence/dreaming/ with fail-closed safety gates and zero-PII bogle_users/{uid}/dream_runs audit. Off: all dreaming cadences and dream_runs reads/writes are strict zero-read/zero-write no-ops.
export const FERNI_DREAMING = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'PR 5.1 Wave 5 (#3682): 3-cadence Dreaming Engine runtime; keep off until Wave 5/7 verification gates pass.',
} as const satisfies FlagSpec;
