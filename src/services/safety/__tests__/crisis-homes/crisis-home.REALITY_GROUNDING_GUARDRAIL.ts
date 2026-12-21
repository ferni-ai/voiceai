import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Reality-grounding guardrail flag (REALITY_GROUNDING_GUARDRAIL, #5971).
 *
 * Adds calm non-validating reality-grounding notes on unshared-reality spirals
 * and yields completely on crisis turns (`careful: true`), never altering or
 * lowering any crisis read or crisis script.
 */
export const REALITY_GROUNDING_GUARDRAIL: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  REALITY_GROUNDING_GUARDRAIL: [
    {
      file: 'src/services/safety/domain/__tests__/reality-grounding.test.ts',
      rows: [
        'keeps grounding directives D4-clean, D3-clean, off by default, and yields completely on crisis turns',
        'wires into live turn-request.ts when REALITY_GROUNDING_GUARDRAIL=on and stays silent when off or in crisis',
      ],
    },
  ],
};

export default REALITY_GROUNDING_GUARDRAIL;
