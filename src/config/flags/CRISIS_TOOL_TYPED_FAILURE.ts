import type { FlagSpec } from '../flag-spec.js';

// on (#4744): a safety tool that fails (provideCrisisResources, guideGroundingExercise, evaluateHumanTransfer, connectToHumanExpert) returns its fallback words as { success: false, error: <the same words> }, so the turn path and the model can tell it failed (services/safety/crisis-tool-failure.ts). The words are unchanged, and the 988 line stays wherever it is today. A tool that works returns exactly what it does on main. Off: the words alone, as on main.
export const CRISIS_TOOL_TYPED_FAILURE = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-03-05',
  issue: '#4744',
} as const satisfies FlagSpec;
