import type { FlagSpec } from '../flag-spec.js';

// off | shadow | canary | live: Intelligent Crisis Kernel v2 rollout mode (src/safety/kernel/kernel.ts).
// off (default): byte-identical no-op parity. shadow: evaluates and records session state without enforcing.
// canary: enforces for eligible canary sessions only. live: enforces across all turns and emits events.
export const CRISIS_KERNEL_V2 = {
  default: 'off',
  owner: 'intelligence',
  kind: 'config',
} as const satisfies FlagSpec;
