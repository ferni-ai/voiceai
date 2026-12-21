import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * STANLEY_BROWN_WARM_PRESENCE strictly appends C-SSRS triage and Stanley-Brown non-abandoning
 * warm presence guidance after existing crisis guidance; it never removes or lowers any line.
 */
export const STANLEY_BROWN_WARM_PRESENCE: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  STANLEY_BROWN_WARM_PRESENCE: [
    {
      file: 'src/services/safety/__tests__/stanley-brown-presence.test.ts',
      rows: ['wires into live crisis-gate decisionFor without lowering guidance or losing 988'],
    },
  ],
};

export default STANLEY_BROWN_WARM_PRESENCE;
