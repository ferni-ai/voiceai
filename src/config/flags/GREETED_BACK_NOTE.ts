import type { FlagSpec } from '../flag-spec.js';

// on | off (kill switch, 2026-12-13, #4535): when the caller only says hello back to the question Ferni just asked ("How's your afternoon going?" / "Hey Ferni."), the turn shape says so, with no story of his own and no "they asked about you", so he doesn't answer his own question. Off: that turn is shaped as before (agents/personas/greeted-back.ts).
export const GREETED_BACK_NOTE = {
  default: 'on',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
