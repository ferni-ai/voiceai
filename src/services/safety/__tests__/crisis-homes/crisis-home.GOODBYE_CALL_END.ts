import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that only decide which words count as a goodbye for the farewell watcher
 * (goodbye-phrases.ts, call-farewell.ts), and so whether a call ends after one. They never change
 * a reply or a read, and add no prompt text. This home is open only to flags whose named rows
 * prove that, with the flag on, a call with crisis risk is still never ended on a goodbye and a
 * goodbye that carries risk (farewell-risk.ts) is still no goodbye.
 *
 * The census (crisis-all-flags-never-lower.test.ts) checks only that each named file exists and
 * holds each title as an it() or test() call. What a row asserts is a reviewer's check.
 */
export const GOODBYE_CALL_END: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  GOODBYE_WORDS_WIDE: [
    {
      file: 'src/agents/shared/__tests__/goodbye-words-wide.test.ts',
      rows: [
        'on: a goodbye on a call with crisis risk never ends it',
        'on: a goodbye that carries risk is still no goodbye',
      ],
    },
  ],
};

export default GOODBYE_CALL_END;
