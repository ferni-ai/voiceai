import type { FlagSpec } from '../flag-spec.js';

export const SEQUENTIAL_EXPERIMENT_GUARDRAILS = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5189',
  context:
    'Enables always-valid mSPRT sequential hypothesis testing and automated guardrail metric regression halting in online experiments.',
} as const satisfies FlagSpec;
