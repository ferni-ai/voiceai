import type { FlagSpec } from '../flag-spec.js';

// off | on (#2469): when the caller only says where they will do an everyday task the call already named (a garage, roof, bridge or river), both classifier reads get a rule that this is the task's plan, not a method. Only on a known call with no risk found and no safety talk in Ferni's line, when the line is bound to that task (it names the task again, or says "do it" at a garage) and every other word in it is everyday, and no caller line holds a crisis pattern, plan wording, an escalate-only cue, a time of night, an engine, another risk word or a heavy risk shape; any other turn reads exactly as before (services/safety/crisis-task-place.ts).
export const CRISIS_CLASSIFIER_TASK_PLACE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-24',
  issue: '#2469',
  context:
    'Safety: expiry only warns. Decide on (permanent) or delete after the classifier eval and a dev nightly.',
} as const satisfies FlagSpec;
