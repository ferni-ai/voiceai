import type { FlagSpec } from '../flag-spec.js';

// on (per person: their cohort value beats the env; needs FACT_SUBJECT_GUARD, which gives the sweep both sides of the call): the after-call fact sweep drops a fact whose words came only from the AI friend and that the caller never said or agreed to, and reads a one-word answer to a question (memory/dynamic/sweep-caller-said.ts); the after-call world facts drop the same guesses (world-model/temporal/ingest.ts). off = everything the model finds is stored, one-word lines are skipped.
export const FACT_SWEEP_CALLER_SAID = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-24',
  issue: '#6216',
  context: 'Keep if guesses stop being stored on dev with no true facts lost; else delete.',
} as const satisfies FlagSpec;
