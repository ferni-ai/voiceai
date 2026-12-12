import type { FlagSpec } from '../flag-spec.js';

// on: < 500ms active-active circuit-breaker failover across 2 STT, 2 LLM (Vertex primary +
// secondary ZDR), and 2 TTS providers with synthetic half-open health probes targeting 99.99%
// call completion (agents/model-provider/provider-failover.ts). Off: direct primary routing.
export const MULTI_PROVIDER_FAILOVER = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4915',
  context:
    'Horizon Wave H0 PR H0.2: < 500ms multi-provider STT/LLM/TTS active-active failover controller.',
} as const satisfies FlagSpec;
