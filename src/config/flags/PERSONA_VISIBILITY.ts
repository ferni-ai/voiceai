import type { FlagSpec } from '../flag-spec.js';

// On: enforces the 7-domain x persona R/L/NONE visibility matrix (W2), Alex sensitive calendar title masking, and content-free owner hints across persona reads. Off: visibility filtering is a no-op (byte-identical to main).
export const PERSONA_VISIBILITY = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'PR 3.1 Wave 3 (W2): least-privilege persona domain visibility matrix and Alex calendar title masking; keep off until PR 3.2 slices and W10 leak probes land.',
} as const satisfies FlagSpec;
