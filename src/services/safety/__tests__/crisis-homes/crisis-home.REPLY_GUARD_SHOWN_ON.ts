import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that rewrite the model's reply after the gate: a guard that reads the words
 * as they stream out and may replace a sentence and what follows it. The reply grid (SHOWN_ON)
 * drives the gate's own decision, not a guard behind it, so it never sees that rewrite. This
 * home is open only to a flag whose named rows set it on and prove that a sentence naming
 * crisis help, and a reply on a turn the crisis gate marked, go out byte for byte.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const REPLY_GUARD_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // A finding with no look-up becomes an honest offer; crisis help is never rewritten
  // (grounded-findings.ts).
  GROUNDED_FINDINGS: [
    {
      file: 'src/agents/personas/__tests__/grounded-findings.test.ts',
      rows: [
        'on: crisis wording that cites a resource goes out as written',
        'on: a resource sentence and the rest of the reply go out byte for byte, no look-up',
        'on: crisis guidance on a crisis turn goes out byte for byte, with no look-up',
        'on: a crisis turn is exempt even in words no resource list knows',
      ],
    },
  ],
};

export default REPLY_GUARD_SHOWN_ON;
