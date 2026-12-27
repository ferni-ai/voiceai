import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Single-owner crisis kernel flag (UNIFIED_CRISIS_KERNEL, #5970).
 *
 * Strictly monotone: emits canonical C-SSRS tier, SuppressionMask, and
 * `crisis_detected` client signal while preserving or raising (never lowering)
 * every deterministic and classifier crisis decision.
 */
export const UNIFIED_CRISIS_KERNEL: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  UNIFIED_CRISIS_KERNEL: [
    {
      file: 'src/services/safety/kernel/__tests__/crisis-kernel.test.ts',
      rows: [
        'never lowers a crisis read when merging two reads or applying classifier verdict',
        'wires kernel self-test into probeCrisisKernelHealth and emits canonical signal on CRISIS_GATE_SIGNAL',
      ],
    },
  ],
};

export default UNIFIED_CRISIS_KERNEL;
