import type { FlagSpec } from '../flag-spec.js';

// on: Extract and track closed-loop commitments made by the caller or third parties during outreach calls, verifying completion and nudging before deadlines slip. Read in agents/multi-agent/commitment-verifier.ts.
export const COMMITMENT_VERIFIER = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
