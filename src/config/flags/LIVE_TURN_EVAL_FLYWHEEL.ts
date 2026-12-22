import type { FlagSpec } from '../flag-spec.js';

// on (with BQ_EVENTS): sample live TURN_RECEIPT rows into ferni_events.eval_results for continuous 7d drift detection (agents/shared/live-turn-eval-flywheel.ts)
export const LIVE_TURN_EVAL_FLYWHEEL = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#5999',
} as const satisfies FlagSpec;
