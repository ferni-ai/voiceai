import type { FlagSpec } from '../flag-spec.js';

/**
 * D4-clean (zero em dashes), persona-distinct, session-anti-repeat barge-in
 * yield phrasing when the caller interrupts or changes course mid-reply.
 * Off by default until verified on dev voice evals (#6075).
 */
export const NATURAL_COURSE_CHANGE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6075',
} as const satisfies FlagSpec;
