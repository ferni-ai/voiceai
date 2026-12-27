import type { FlagSpec } from '../flag-spec.js';

// on: a plain one-clause imperative that says how long ("set a timer for ten minutes") forces that request's tool choice to quickTimer (one that says when, to quickAlarm, only when offered); never on a negated ask, anything outside that grammar, a main-lane request or the request after a tool call. Read in timer-ask-tool.ts (forcedToolFor) from ferni-agent.ts llmNode; off = the model chooses, as before.
export const TIMER_ASK_FORCES_TOOL = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-25',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4466',
} as const satisfies FlagSpec;
