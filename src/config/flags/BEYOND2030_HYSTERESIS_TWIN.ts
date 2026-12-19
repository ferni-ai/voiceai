import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /api/ambient-mode/life-pareto/hysteresis-twin for multi-week coupled burnout-hysteresis and counterfactual trajectory simulation. Off: returns false with byte-identical off behavior.
export const BEYOND2030_HYSTERESIS_TWIN = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Beyond-2030 B1: coupled nonlinear burnout-hysteresis and multi-month counterfactual life-trajectory twin detecting tipping-point cliffs and early-leverage inflection moves.',
} as const satisfies FlagSpec;
