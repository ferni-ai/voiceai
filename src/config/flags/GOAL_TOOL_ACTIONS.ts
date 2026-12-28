import type { FlagSpec } from '../flag-spec.js';

export const GOAL_TOOL_ACTIONS = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-03-26',
  issue: '#3958',
} as const satisfies FlagSpec;
