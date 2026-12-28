import type { FlagSpec } from '../flag-spec.js';

/**
 * Delight Wave Q1.3: comedic beat pauses (380-500ms on dry contrast pivots),
 * five curated Sonic 3.6 micro-registers, and whisper proximity EQ.
 * Default off; hard-gated by quirksAllowed() and voice capabilities.
 */
export const EXPRESSIVE_REGISTERS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
} as const satisfies FlagSpec;
