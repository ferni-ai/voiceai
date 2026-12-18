import type { FlagSpec } from '../flag-spec.js';

// on: a fact deep extraction's self-questioning pass added is stored only when the caller's own words back its value (memory/dynamic/refine-caller-backed.ts); the facts the first extraction found are untouched. shadow: every fact is stored and the counts (added, backed, would drop) are logged. Off: as main. Read from the process env: a person's cohort value can't say shadow.
export const REFINE_FACTS_CALLER_BACKED = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-02-27',
  issue: '#4580',
  context:
    'Shadow on dev first; turn on only if the would-drop counts line up with the invented-detail nights and cross-call-memory recall holds; else delete.',
} as const satisfies FlagSpec;
