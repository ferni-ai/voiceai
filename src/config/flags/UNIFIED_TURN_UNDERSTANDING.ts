import type { FlagSpec } from '../flag-spec.js';

// on: projects canonical L3:understanding TurnReading (understanding/domain/project-turn-reading.ts)
// into live Understanding inside turn-reading-shadow.ts + turn-understanding.ts so one semantic
// read drives turn shaping without a second parallel LLM call.
// off: shadow logging only; turn-understanding.ts reads exclusively from its own TurnUnderstander.
export const UNIFIED_TURN_UNDERSTANDING = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6044',
} as const satisfies FlagSpec;
