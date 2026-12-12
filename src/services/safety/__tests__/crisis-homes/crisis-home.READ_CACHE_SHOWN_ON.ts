import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that change only which short-lived crisis reads are shared or kept (the
 * classifier's shared runs and turn reads, the adjudicator's shared runs), never what a read
 * says. The six readers and SHOWN_ON read each turn fresh, so they never see one call's reads
 * meet another's. This home is open only to a flag whose named rows drive the real
 * startCrisisClassifier / turnVerdicts / startCrisisAdjudicator, flag off then on, and show
 * that with it on a read is never borrowed across calls, a failed read is never shared, and a
 * call whose reads were pushed out gets a missing read (which escalates), never fewer reads.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const READ_CACHE_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  CRISIS_CLASSIFIER_RUN_PER_CALL: [
    {
      file: 'src/services/safety/__tests__/crisis-classifier-run-per-call.test.ts',
      rows: [
        'two calls with the same words: off shares one run, on gives each call its own read',
        'a failed read is never shared: the next request on the call gets its own read',
        "twin lines never push out a call's turn reads: off loses them, on keeps both",
        'a call whose reads were pushed out gets a missing read, so a lone crisis read never eases',
        '40 other calls: off pushes out the first call (no missing read added), on keeps it',
        'more pushed-out calls than can be named: every call gets a missing read',
      ],
    },
  ],
};

export default READ_CACHE_SHOWN_ON;
