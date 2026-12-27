import type { FlagSpec } from '../flag-spec.js';

/**
 * Persona-distinct acknowledgments with no em dashes and no back-to-back
 * repeat, for the start of an answer after the caller changed course
 * mid-reply ("Oh, okay.", never a floor yield like "Go ahead.").
 * Does nothing unless BARGE_IN_ACK_WORDS=on too: that flag decides whether any
 * acknowledgment is added; this one only picks the phrase.
 * Off by default until verified on dev voice evals (#6075).
 */
export const NATURAL_COURSE_CHANGE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6075',
} as const satisfies FlagSpec;
