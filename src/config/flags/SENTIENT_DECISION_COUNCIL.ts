import type { FlagSpec } from '../flag-spec.js';

// On: enables multi-perspective test-time Decision Council deliberation and L5 reversible execution plans on POST /api/vibe/sentient/deliberate. Off: endpoint returns false with byte-identical off behavior.
export const SENTIENT_DECISION_COUNCIL = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Sentient Mind S3: background test-time-compute Decision Council with adversarial steel-manning, regret minimization, and reversible L5 execution blueprints.',
} as const satisfies FlagSpec;
