import type { FlagSpec } from '../flag-spec.js';

// on: VOICE_DISTRIBUTED_TRACING turn spans gain a tool_exec span (error status when a tool
// failed) and the prompt cache-hit percent on llm_ttft, both numbers only.
// off: the turn spans are as before.
export const VOICE_TRACE_TOOL_SPANS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#5999',
  context:
    'Voice traces: a tool_exec span per turn with tools, and the prompt cache-hit percent on llm_ttft.',
} as const satisfies FlagSpec;
