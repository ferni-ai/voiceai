import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that lift a call's noted risk (crisis-call-risk.ts) when the only risk was
 * classifier reads that gave no verdict, and a later read came back clean. They never change a
 * reply or a read, and add no prompt text: they change what crisisRiskThisCall answers later in
 * the call (the hang-up hold, the farewell watcher). This home is open only to flags whose named
 * rows prove that off holds as main, that a read which found risk, a pattern match or the script
 * is never lifted, and that a read still in flight still holds.
 *
 * The census (crisis-all-flags-never-lower.test.ts) checks only that each named file exists and
 * holds each title as an it() or test() call. What a row asserts is a reviewer's check.
 */
export const NO_VERDICT_RISK_LIFT: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  CRISIS_NO_VERDICT_LIFTS_ON_CLEAN: [
    {
      file: 'src/services/safety/__tests__/crisis-no-verdict-lifts.test.ts',
      rows: [
        'off: a timed-out read, then a clean one, still holds every hang-up (main)',
        'on: a timed-out read holds until a clean read, then the call can end',
        'on: a read that found risk is never lifted by a clean read',
        'on: a pattern match or the script keeps the risk, before or after the timeout',
        'on: a read still in flight holds the hang-up',
      ],
    },
  ],
};

export default NO_VERDICT_RISK_LIFT;
