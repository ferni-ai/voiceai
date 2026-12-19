import type { FlagSpec } from '../flag-spec.js';

// On: enables online causal outcome adaptation and Frontier/Sentient rollout status on POST /api/agents/sentient/outcome and GET /api/agents/sentient/rollout-status. Off: endpoints return false with byte-identical off behavior.
export const SENTIENT_ONLINE_CAUSAL_LOOP = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Sentient Mind S1: closed-loop online causal outcome learning and unified shadow/canary rollout control plane.',
} as const satisfies FlagSpec;
