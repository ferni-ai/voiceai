import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * ACTION_GATE_SAFETY_SYNC only tightens UnifiedActionGate by consulting live crisisRiskThisCall
 * for T1-T3 side-effecting actions; it never alters any crisis detector, crisis guidance, or reply.
 */
export const ACTION_GATE_SAFETY_SYNC: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  ACTION_GATE_SAFETY_SYNC: [
    {
      file: 'src/services/actions/__tests__/action-gate-safety-sync.test.ts',
      rows: [
        'syncs live crisisRiskThisCall into ActionGate when ACTION_GATE_SAFETY_SYNC=on and leaves flag-off untouched',
      ],
    },
  ],
};

export default ACTION_GATE_SAFETY_SYNC;
