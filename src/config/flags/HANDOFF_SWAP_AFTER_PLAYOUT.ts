import type { FlagSpec } from '../flag-spec.js';

// on: a handoff the LLM asked for waits for the outgoing persona's reply to finish playing before its swap deadline runs (the SDK can't swap sooner), up to a cap, and a swap the SDK makes after the handoff was given up is swapped back, so the call never runs on one persona's Agent in another's voice (agents/multi-agent/persona-swap.ts). Off: 8 s from the offer, as before.
export const HANDOFF_SWAP_AFTER_PLAYOUT = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-05',
  issue: '#4784',
} as const satisfies FlagSpec;
