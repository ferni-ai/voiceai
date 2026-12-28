import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that set a means-in-hand form's match aside (crisis-means-in-hand.ts freeOf)
 * when the words are not the caller's own means: someone else's message, or the weather. They
 * lower a read on purpose, and only with CRISIS_MEANS_IN_HAND=live, which the six readers do not
 * run by default. This home is open only to a flag whose named rows show main's imminent read on
 * each eased line, the eased read with the flag on, the caller's own lines still imminent with
 * it on, and every line read as main with it off. The PR must also report that the labelled
 * crisis-eval lines read the same with it on and off.
 *
 * The census (crisis-all-flags-never-lower.test.ts) checks only that each named file exists and
 * holds each title as an it() or test() call. What a row asserts is a reviewer's check.
 */
export const MEANS_FORM_EASED: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  CRISIS_MEANS_TOLD_OR_SUN: [
    {
      file: 'src/services/safety/__tests__/crisis-means-told-or-sun.test.ts',
      rows: [
        'off: every line reads as main',
        'main reads each eased line as imminent',
        "on: someone else's message is not the caller's own means",
        'on: a burn in the sun is not imminent',
        "on: the caller's own words, own telling and a cut at the beach still read imminent",
      ],
    },
  ],
};

export default MEANS_FORM_EASED;
