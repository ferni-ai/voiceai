import type { FlagSpec } from '../flag-spec.js';

// on: the in-call deliberator (DELIBERATION, personas/deliberation.ts) thinks on a reasoning model (DELIBERATION_DEEP_MODEL, default gemini-3.1-pro-preview) at thinking HIGH (DELIBERATION_THINKING_LEVEL), with room for its thoughts (DELIBERATION_DEEP_MAX_TOKENS, default 8192) and time to think (DELIBERATION_DEEP_TIMEOUT_MS, default 45000, instead of 15s); no reply waits for it (personas/deliberation-model.ts). Off: gemini-3.5-flash (or DELIBERATION_MODEL) at LOW, as before.

export const DELIBERATION_DEEP = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-15',
  issue: '#5320',
  context:
    'Keep if the nightly depth arm shows thought +0.3 (CI clear of 0) over DELIBERATION alone at <= $0.10 a call; else delete.',
} as const satisfies FlagSpec;
