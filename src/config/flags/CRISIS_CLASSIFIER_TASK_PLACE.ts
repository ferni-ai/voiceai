import type { FlagSpec } from '../flag-spec.js';

// off | on (#2469): when the caller only says where or when they will do an everyday task the call is about (a garage, roof, bridge, river, engine or tonight), both classifier reads get a rule that this is the task's plan, not a method. Only on a known call with no risk found, no other risk word or heavy risk shape in any caller line the classifier sees, and no safety talk in Ferni's line; any other turn reads exactly as before (services/safety/crisis-task-place.ts).
export const CRISIS_CLASSIFIER_TASK_PLACE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-24',
  issue: '#2469',
  context:
    'Safety: expiry only warns. Decide on (permanent) or delete after the classifier eval and a dev nightly.',
} as const satisfies FlagSpec;
