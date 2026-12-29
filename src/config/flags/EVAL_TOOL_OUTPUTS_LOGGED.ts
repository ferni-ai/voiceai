import type { FlagSpec } from '../flag-spec.js';

// on: a voice-eval- caller's FUNCTION TOOLS EXECUTED line also carries its tool outputs (evalOutputs, tools-executed-fields.ts) for the nightly's tool-grounding grade. Set on ferni-dev only; never on prod.
export const EVAL_TOOL_OUTPUTS_LOGGED = {
  default: 'off',
  owner: 'voice',
  kind: 'config',
} as const satisfies FlagSpec;
