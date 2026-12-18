import type { FlagSpec } from '../flag-spec.js';

// On: enables Acoustic-Lexical Incongruence & Paralinguistic Affective Fusion on POST /api/ambient-mode/prosody-affect. Off: endpoint returns false with byte-identical off behavior.
export const FRONTIER_PROSODY_INCONGRUENCE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Beyond-Frontier 2027 PR B: acoustic-lexical incongruence detection and paralinguistic prosody pacing fused with cognitive restraint.',
} as const satisfies FlagSpec;
