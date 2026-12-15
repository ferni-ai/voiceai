import type { FlagSpec } from '../flag-spec.js';

// on: 3-loop dual-process voice cognition with <150ms single-pass current-turn N classifier and knowledge-boundary router (agents/cognition/dual-process/runtime.ts). Off: legacy turn path unchanged.
export const DUAL_PROCESS_COGNITION = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4920',
  context:
    'Keep if single-pass current-turn N classification hits <150ms p95 with zero N+1 lag; else delete.',
} as const satisfies FlagSpec;
