import type { FlagSpec } from '../flag-spec.js';

// on: while the caller talks, the heartbeat thinker (agents/cognition/dual-process/heartbeat-thinker.ts) starts up to 4 read-only lookups per turn (memory recall, contacts, calendar) through the call's own tools, none during a crisis turn, and checks them against the finished turn. Results are logged only. Off: no lookups before the caller finishes.
export const HEARTBEAT_SPECULATIVE_THINKER = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#6588',
  context:
    'Keep if mid-utterance read-only speculative lookups reach >=50% pre-EOT coverage with zero stale leaks; else delete.',
} as const satisfies FlagSpec;
