/**
 * Crisis-lane flags that change only whether what the caller says becomes a turn at all: a word
 * the voice SDK would drop during a paused reply (patches/@livekit__agents@1.11.1.patch), before
 * any crisis read or the reply gate runs. The six readers and SHOWN_ON read turns that were
 * already made, so neither sees a turn that was never made. This home is open only to a flag
 * whose named rows run the real patched onEndOfTurn against the real crisis-call state, flag off
 * then on, and show that with it on a crisis call gains turns and never loses one (its words
 * are answered where off dropped them, and a check that is missing or throws counts as risk),
 * that a call with no crisis risk is unchanged, that off is exactly main, and that every live
 * call installs the check.
 *
 * The census (crisis-all-flags-never-lower.test.ts) checks that each named file exists and
 * holds each title as an it() or test() call, as for MEMORY_ONLY. What a row asserts is a
 * reviewer's check.
 */

import type { MemoryOnlyRow } from './crisis-home-row.js';

export const TURN_COMMIT_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // A backchannel during a paused reply on a crisis call is a turn, and is answered (#4585).
  BACKCHANNEL_CRISIS_GUARD: [
    {
      file: 'src/agents/multi-agent/__tests__/backchannel-crisis-guard.test.ts',
      rows: [
        'on: crisis script said earlier in the call, then a yes during the pause, is answered',
        "on: an earlier turn's read still in flight counts, the backchannel is answered",
        'on: no probe on the session counts as risk (fail closed)',
        'on: a probe that throws counts as risk (fail closed)',
        'on: a call with no crisis risk is unchanged, the backchannel is dropped',
        'off: a crisis call is exactly main, the backchannel is dropped',
        'every live call installs it, for that call',
      ],
    },
  ],
};

export default TURN_COMMIT_SHOWN_ON;
