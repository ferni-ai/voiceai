import type { FlagSpec } from '../flag-spec.js';

/**
 * Persona-distinct, D4-clean, session-anti-repeat spontaneous micro-speech for
 * tool waits, lookup bridges, mind-paced articulation bridges, and mid-thought pivots.
 * Off by default until verified on dev voice evals (#6060).
 */
export const HUMAN_SPONTANEOUS_SPEECH = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6060',
} as const satisfies FlagSpec;
