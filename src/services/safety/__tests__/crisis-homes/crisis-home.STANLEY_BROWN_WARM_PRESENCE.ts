import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * STANLEY_BROWN_WARM_PRESENCE adds warm presence lines inside buildCrisisGuidance's MUST list; it
 * never removes or lowers a line, every added line that names 988 keeps it in this reply, and an
 * imminent read still gets the same replace script.
 */
export const STANLEY_BROWN_WARM_PRESENCE: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  STANLEY_BROWN_WARM_PRESENCE: [
    {
      file: 'src/services/safety/__tests__/stanley-brown-presence.test.ts',
      rows: [
        'on, guide-path reads (T1 and T2): the 988 MUST stays and every added 988 line keeps it in this reply',
        'third party: the 988-on-their-behalf MUST stays and the added line keeps 988 in this reply',
        'an imminent line still replaces the reply with the same script, flag on or off',
      ],
    },
  ],
};

export default STANLEY_BROWN_WARM_PRESENCE;
