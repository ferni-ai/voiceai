import type { FlagSpec } from '../flag-spec.js';

// off | on (#4894): the caller's life lines (WORLD_FACTS_IN_CALL: plans, places and people, world-model/temporal/in-call.ts) never reach a request on a call with crisis risk noted or with crisis words this turn, with the context packet or without it. The same turns CRISIS_NO_MEMORY_RECALL holds remembered facts for (agents/personas/context-packet/turn-packet.ts crisisMoment); its own switch, so prod changes only on its own yes. Ordinary turns are unchanged. Owner 'intelligence': the world model is intelligence's.
export const CRISIS_NO_LIFE_LINES = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4894',
  context:
    'dev on, then a crisis-marked turn must carry no life line on either path; prod on the owner yes',
} as const satisfies FlagSpec;
