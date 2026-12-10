import type { FlagSpec } from '../flag-spec.js';

// On: enables W6 read-time WellnessSignals 14-day baseline trend computation over Apple Health v2 and Whoop daily totals (src/memory/ontology/ports/wellness.ts) with zero writes to facts. Off: zero-read/zero-write no-op.
export const WELLNESS_SIGNALS = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'PR 2.4 Wave 2 (W6): read-time WellnessSignals port over daily health totals; keep off until wellness privacy & eval gates pass.',
} as const satisfies FlagSpec;
