import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that change only which classifier runs count as one reader for the
 * CRISIS_CONFIRMED_CALL_RISK confirm (crisis-one-reader.ts readerKey). No read, verdict or reply
 * text changes; a call that is not confirmed gets the after-check read, which may ease it. This
 * home is open only to a flag whose named rows, through the real reply gate and turn pipeline,
 * show the count with the flag off (as main) and on, and that a pattern with the classifier still
 * confirms with it on.
 *
 * The census (crisis-all-flags-never-lower.test.ts) checks only that each named file exists and
 * holds each title as an it() or test() call. What a row asserts is a reviewer's check.
 */
export const READER_COUNT: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  CRISIS_ONE_READER_PER_LINE: [
    {
      file: 'src/agents/personas/__tests__/crisis-confirm-one-reader.test.ts',
      rows: [
        'off: a different Ferni line, prompt or model is another reader, as on main',
        'on: the same line under two prompts, two models, Ferni lines or earlier lines is one reader',
        'on: two different caller lines are two readers',
        'on: gate + pipeline on different Ferni lines are one reader, so the after-check eases it',
        'on: a pattern and the classifier on one turn still confirm the call',
      ],
    },
  ],
};

export default READER_COUNT;
