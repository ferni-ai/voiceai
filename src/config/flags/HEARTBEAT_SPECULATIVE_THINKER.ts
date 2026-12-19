import type { FlagSpec } from '../flag-spec.js';

// on: mid-utterance Heartbeat Thinking (Delta=600ms, K<=3) dispatches strictly read-only speculative lookups validated at EOT (agents/cognition/dual-process/heartbeat-thinker.ts). Off: no speculative mid-utterance jobs.
export const HEARTBEAT_SPECULATIVE_THINKER = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4920',
  context:
    'Keep if mid-utterance read-only speculative lookups reach >=50% pre-EOT coverage with zero stale leaks; else delete.',
} as const satisfies FlagSpec;
