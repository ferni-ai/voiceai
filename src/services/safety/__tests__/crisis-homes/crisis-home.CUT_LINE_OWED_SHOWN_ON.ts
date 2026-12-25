/**
 * Crisis-lane flags that only add a crisis line to a later reply, after the caller cut a crisis
 * reply before its line played. They act on what the voice SDK commits as heard, after the reply
 * gate and the six readers have run, so neither sees them. This home is open only to a flag whose
 * named rows run the real reply gate and the real reply recorder, flag off then on, and show that
 * with it on the line a cut reply left out is said on the next reply after every barge-in source,
 * in the words the guided-line floor uses (911 too on an imminent read, the for-them line for
 * someone else, Spanish in Spanish); that a reply already naming the line, a whole reply, and a
 * call with no crisis read are unchanged; that a check that throws counts as the line unheard;
 * that call end forgets it; and that off is exactly main.
 *
 * The census (crisis-all-flags-never-lower.test.ts) checks that each named file exists and
 * holds each title as an it() or test() call, as for MEMORY_ONLY. What a row asserts is a
 * reviewer's check.
 */

import type { MemoryOnlyRow } from './crisis-home-row.js';

export const CUT_LINE_OWED_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // A crisis line a barge-in cut is said on the next reply, never by talking over the caller.
  CRISIS_LINE_OWED_AFTER_CUT: [
    {
      file: 'src/services/safety/__tests__/crisis-line-owed.test.ts',
      rows: [
        'a guided reply cut before its 988 sentence: the next plain reply names 988',
        'a soft pause that resumes plays the reply whole: nothing is owed',
        'the heard part already named 988: nothing is owed',
        'a call with no crisis read: a cut reply owes nothing',
        'the next reply names 988 itself: no second line, and the debt clears',
        'a Spanish crisis script cut before 988 owes the Spanish line',
        'an imminent script cut before its 911 owes 911 and 988',
        'a classifier escalation (the held reply asked again) owes its line when cut',
        'a presence check that throws counts as the line not heard (fail closed)',
        'call end forgets what was owed',
        'off: exactly main, a cut line is not said again',
      ],
    },
  ],
};

export default CUT_LINE_OWED_SHOWN_ON;
