import type { FlagSpec } from '../flag-spec.js';

// off | on (intelligence, 2027-01-02): when a provisional crisis memory hold lifts
// (CRISIS_TIMEOUT_HOLD_RELEASE), memory writers hear it and may save again the lines the hold
// dropped, each one cleared first (its reads were clean, or a fresh read of a line that gave no
// verdict says none; risk words never clear); they hear it when the hold stands again; a hold already due at
// call end lifts before teardown. Replies, call risk, 988, the gate and the after-call tasks are
// unchanged (services/safety/crisis-hold-lift.ts).
export const CRISIS_HELD_LINES_REPLAY = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-04-02',
  issue: 'https://github.com/ferni-ai/voiceai/issues/6633',
  context:
    'Save the harmless lines a timed-out crisis check kept from memory, once three clean reads lift that hold, while every real crisis read keeps them out.',
} as const satisfies FlagSpec;
