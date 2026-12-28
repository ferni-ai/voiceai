import type { FlagSpec } from '../flag-spec.js';

/**
 * Persona-distinct, valence-gated contextual and breath-valley backchanneling
 * with shuffled-bag 90s anti-repetition using each persona's pre-rendered clips.
 * Off by default until verified on dev voice evals (#6072).
 */
export const LIVING_BACKCHANNEL_V2 = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6072',
} as const satisfies FlagSpec;
