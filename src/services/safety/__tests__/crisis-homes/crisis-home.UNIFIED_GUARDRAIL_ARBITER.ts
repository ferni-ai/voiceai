import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * UNIFIED_GUARDRAIL_ARBITER only suppresses lower-tier relational notes (teasing,
 * anti-sycophancy, dependency) when a higher-tier protective boundary or crisis turn is
 * active; it never weakens crisis detection, crisis guidance, minor care, or sexual boundaries.
 */
export const UNIFIED_GUARDRAIL_ARBITER: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  UNIFIED_GUARDRAIL_ARBITER: [
    {
      file: 'src/services/safety/__tests__/guardrail-arbiter.test.ts',
      rows: [
        'never drops protective boundaries on a crisis turn while suppressing lower relational cues',
      ],
    },
  ],
};

export default UNIFIED_GUARDRAIL_ARBITER;
