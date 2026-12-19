import type { FlagSpec } from '../flag-spec.js';

// on: enables deterministic sha256(userId + flagName) percentage-ring cohort rollouts (owner -> 5% -> 25% -> 100%) with Firestore remote config, LiveKit room attribute sync, fail-closed kill switches, and automated SLO-monitored ramp/revert. Off: byte-identical fallback to base env flag behavior with zero remote lookups or room writes.
export const COHORT_ROLLOUT_ENGINE = {
  default: 'off',
  owner: 'platform',
  kind: 'kill-switch',
  context:
    'Master gate for Wave H0 PR H0.1 deterministic cohort rollout engine and SLO monitor; off by default.',
} as const satisfies FlagSpec;
