import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * LIVE_RELATIONAL_AUDIT runs a zero-latency shadow audit on completed spoken replies after
 * streaming finishes; it logs zero-PII telemetry only and never modifies or lowers crisis replies.
 */
export const LIVE_RELATIONAL_AUDIT: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  LIVE_RELATIONAL_AUDIT: [
    {
      file: 'src/services/safety/__tests__/relational-audit.test.ts',
      rows: [
        'returns null when LIVE_RELATIONAL_AUDIT is off and audits without altering stream chunks when on',
      ],
    },
  ],
};

export default LIVE_RELATIONAL_AUDIT;
