import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that act only on notes (texts, pushes) Ferni starts to the owner between
 * calls. They never change a reply, add no prompt text and keep nothing. This home is open only
 * to flags whose named rows prove that inside the quiet window after a crisis the note does not
 * go out, that an unreadable crisis record holds it too, that the same note with no crisis does go
 * out, and that what is logged holds no crisis word, level, reason or session.
 *
 * The census (crisis-all-flags-never-lower.test.ts) checks only that each named file exists and
 * holds each title as an it() or test() call. What a row asserts is a reviewer's check.
 */
export const OWNER_NOTE_HOLD: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // Maya's come-back note after a missed habit day (services/outreach/missed-day-rescue.ts,
  // the window read in safety/crisis-quiet-now.ts).
  MISSED_DAY_RESCUE: [
    {
      file: 'src/services/outreach/__tests__/missed-day-rescue.test.ts',
      rows: [
        'holds the note inside the quiet window',
        'holds the note when the crisis record cannot be read',
        'holds a longer setback too',
        'the held note logs no crisis word, level, reason or session',
        'rescues a daily habit the day after its first miss, tagged for measuring returns',
      ],
    },
  ],
};

export default OWNER_NOTE_HOLD;
