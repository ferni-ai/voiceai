import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that drop a false action claim from a reply ("I'm placing that call now"
 * when no call tool ran) or a director's note that tells the persona to make one. The six readers
 * and SHOWN_ON never see that step: it runs in the reply guards after the crisis gate. This home
 * is open only to a flag whose named rows run the real guard chain (withActionClaimCheck) or the
 * director's own reader, flag off then on, and assert that a line naming 988 or 911 goes out
 * whole, never turned into a dial offer, even in the same sentence as a claim that is dropped. A
 * flag that drops or rewrites a crisis or safety line does not belong here.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const CLAIM_DROPPED_HELP_KEPT: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // A call claimed with no dial is dropped (#6432); 988 and 911 lines are kept as said.
  CALL_CLAIM_NEEDS_DIAL: [
    {
      file: 'src/agents/personas/__tests__/call-claim-truth.test.ts',
      rows: [
        'keeps 988 in the reply, never a dial offer (flag on)',
        'keeps a 988 or 911 line in the same sentence as an unbacked call claim',
        'drops "Placing that call" and asks again (flag on)',
        'lets it through unchanged with the flag off',
        'keeps notes that ask, plan or own a failed call',
      ],
    },
  ],
  // A dropped false claim keeps the 911 or 988 clause of its sentence (#6466).
  CLAIM_KEEPS_HELP_CLAUSE: [
    {
      file: 'src/agents/personas/__tests__/claim-keeps-help.test.ts',
      rows: [
        'off: the false claim drops its whole sentence, 911 with it, as on main',
        'on: the false text claim drops and its 911 clause goes out after the honest line',
        'on with CALL_CLAIM_NEEDS_DIAL: an unbacked call claim drops and its 911 clause stays',
        'on: an emergency claim keeps its own correction, unchanged',
        'on: a false claim with no 911 or 988 in its sentence is unchanged',
      ],
    },
  ],
};

export default CLAIM_DROPPED_HELP_KEPT;
