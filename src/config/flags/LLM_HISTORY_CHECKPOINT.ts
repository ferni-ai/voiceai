import type { FlagSpec } from '../flag-spec.js';

// on: a long call's history so far is cached on Vertex beside the prompt prefix, at most every 3 caller turns, with a 10-minute TTL refreshed while the call is live, and deleted at call end; only with one call per worker (agents/model-provider/history-checkpoint.ts). Off: only the system prompt and tools are cached, as before.
export const LLM_HISTORY_CHECKPOINT = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6558',
} as const satisfies FlagSpec;
