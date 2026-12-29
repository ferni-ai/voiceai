import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that act only when the voice gate's escalation chain (the easing steps after
 * the classifier's verdict) is still running past a deadline. No call in the reply grid reaches
 * that: its classifier answers settle the chain at once, so SHOWN_ON cannot see these flags.
 * This home is open only to a flag whose named rows run the escalation the gate hands its
 * check-in (gateEscalation), flag off then on, and assert that at the deadline the classifier's
 * own decision stands, never lower than its read; that a chain inside the deadline keeps its own
 * answer; and that a rejection inside it still rejects.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for TEXT_SHOWN_ON. What a row asserts is a reviewer's check.
 */
export const ESCALATION_DEADLINE: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  CRISIS_ESCALATION_DEADLINE: [
    {
      file: 'src/agents/personas/__tests__/crisis-escalation-deadline.test.ts',
      rows: [
        'off: the escalation is the gate own, untouched',
        'on, a chain that never settles: the classifier own decision stands at the deadline',
        'on, a late chain on a verdict that never raised the read: none stands, the held reply goes',
        'on, a chain inside the deadline: its own answer, eased or not, and no deadline line',
        'on, a chain that rejects inside the deadline still rejects (crisis-gate-failure.ts logs it)',
      ],
    },
  ],
};

export default ESCALATION_DEADLINE;
