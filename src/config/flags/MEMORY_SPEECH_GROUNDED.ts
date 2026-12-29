import type { FlagSpec } from '../flag-spec.js';

// on: a sentence saying what the caller told Ferni, or answering a question about the caller's own life with names, places, numbers or dates, stands only when those are in what he was given this request (caller turns, recall notes, tool results; never his own replies); otherwise it becomes a question or "you haven't told me that yet" and the reply ends (agents/personas/memory-claim-guard.ts, memory-claims.ts). shadow: logs MEMORY_CLAIM_WOULD_CUT, changes nothing. off: as before.
export const MEMORY_SPEECH_GROUNDED = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#4580',
} as const satisfies FlagSpec;
