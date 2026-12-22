import type { FlagSpec } from '../flag-spec.js';

/**
 * Overnight sleep/dream episodic-to-semantic consolidation in pondering:
 * synthesizes cross-day recurring themes into at most 2 earned realizations
 * with organic surfacing cues while pruning stale untouched open loops.
 * Off by default until verified on dev (#6089).
 */
export const SLEEP_DREAM_CONSOLIDATION = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6089',
} as const satisfies FlagSpec;
