import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * GOAL_TOOL_ACTIONS (goal-actions.ts) lets the goal tools do their other actions. It reads the
 * call's holds only to stand down: on a call with crisis risk or a care or crisis hold it stores
 * nothing and says so in a reply with no crisis word. It reads no crisis detector, script or
 * safety tool, and the reply grid never runs a goal tool. This home is open only to this flag;
 * its rows run the registered tool, built with no session as the default tool path builds it,
 * with the hold on the live call it runs in, and assert nothing is stored and the reply holds no
 * crisis word.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const GOAL_TOOL_ACTIONS: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  GOAL_TOOL_ACTIONS: [
    {
      file: 'src/tools/domains/life-planning/__tests__/goal-tool-actions.test.ts',
      rows: [
        'crisis risk on the live call, tool built with no session: nothing is stored, no crisis words',
        'a care hold on the live call, tool built with no session: nothing is stored, no crisis words',
      ],
    },
  ],
};

export default GOAL_TOOL_ACTIONS;
