import type { FlagSpec } from '../flag-spec.js';

// on: a tool offered for one turn (TOOLS_SAME_TURN) that the model calls joins the agent's own tools, so its call and output stay in the chat history (agents/personas/called-tools-stay.ts). Off: with PERSONA_TOOLSETS that result is gone by the next turn, as before.
export const TOOLS_CALLED_STAY = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#5320',
} as const satisfies FlagSpec;
