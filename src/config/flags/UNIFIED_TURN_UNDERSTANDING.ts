import type { FlagSpec } from '../flag-spec.js';

// on: projects the canonical L3:understanding TurnReading (understanding/domain/project-turn-reading.ts)
// into the live Understanding (turn-reading-shadow.ts -> turn-understanding.ts). When its text matches
// the turn, understandingFor returns it instead of the TurnUnderstander's read. The TurnUnderstander
// still runs, so both reads happen; this flag only picks which one shapes the turn.
// off: shadow logging only; turn-understanding.ts reads exclusively from its own TurnUnderstander.
export const UNIFIED_TURN_UNDERSTANDING = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6044',
} as const satisfies FlagSpec;
