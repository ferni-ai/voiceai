import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * REMINDER_ASK_FOR_TIME (reminder-ask-for-time.ts) has setReminder hold a reminder with no spoken
 * time and ask for one. It reads the call's holds only to stand down: on a call with crisis risk
 * or a care or crisis hold, setReminder asks as on main, holds nothing and saves nothing. It reads
 * no crisis detector, script or safety tool, and the reply grid never runs setReminder. This home
 * is open only to this flag; its rows run the registered tool, built with no session as the
 * default tool path builds it, with the hold on the live call it runs in, and assert main's ask
 * and that nothing is held or saved.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const REMINDER_ASK_FOR_TIME: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  REMINDER_ASK_FOR_TIME: [
    {
      file: 'src/tools/domains/productivity/__tests__/reminder-ask-for-time.test.ts',
      rows: [
        "crisis risk on the live call, tool built with no session: main's ask, nothing held or saved",
        "a care hold on the live call, tool built with no session: main's ask, nothing held or saved",
      ],
    },
  ],
};

export default REMINDER_ASK_FOR_TIME;
