import type { FlagSpec } from '../flag-spec.js';

// On: enables the sub-5ms Unified Live Voice-Loop Cognitive Bus inside human-micro-speech.ts, orchestrating prosody incongruence, alliance repair, epistemic anti-sycophancy, human agency, surprise gating, and multi-hop spreading activation per voice turn. Off: byte-identical off behavior.
export const UNIFIED_COGNITIVE_BUS = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Unified Live Voice-Loop Cognitive Bus orchestrating prosody incongruence, alliance rupture repair, epistemic anti-sycophancy, human agency, surprise gating, and spreading activation with fail-closed safety suppression.',
} as const satisfies FlagSpec;
