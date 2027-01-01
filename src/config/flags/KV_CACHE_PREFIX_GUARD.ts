import type { FlagSpec } from '../flag-spec.js';

// on: monitors live per-session KV-cache hit ratios (target >= 0.85) and mid-call same-persona
// prefix-hash invalidations inside TURN_RECEIPT emission (agents/shared/kv-cache-guard.ts).
// off: zero-allocation pass-through with identical turn receipt emission.
export const KV_CACHE_PREFIX_GUARD = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#5999',
  context:
    'Frontier KV-cache guard: detects mid-call prefix invalidations and <85% warmed cache-hit-rate regressions in live calls.',
} as const satisfies FlagSpec;
