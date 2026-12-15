import type { FlagSpec } from '../flag-spec.js';

// on: enables overnight Moment Radar anticipatory action staging cards
// (src/execution/staging/), /api/actions/staged* endpoints (src/api/routes/staged-actions.ts),
// and ActionGate-verified provider write & chief-of-staff task adapters.
// Off: preserves existing routes, tasks, and provider behavior byte-identically.
export const ANTICIPATORY_ACTION_STAGING = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: 'https://github.com/ferni-ai/voiceai/issues/2778',
  context:
    'Wave 10 PR 10.3: Moment Radar anticipatory action staging cards and ActionGate-verified provider write adapters; promote or delete by expiry.',
} as const satisfies FlagSpec;
