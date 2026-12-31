import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that add one written rule to the end of every crisis guidance shape
 * (crisis-guard.ts buildCrisisGuidance and the who-read shapes). The six readers never see the
 * guidance's words, so this home is open only to a flag whose named rows show, for each shape,
 * that with the flag on the guidance is the guidance with it off plus the rule, byte for byte,
 * so no MUST line (988 included) moves or changes, and that with it off nothing is added. A flag
 * that removes or rewrites a guidance line does not belong here.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const GUIDANCE_RULE_ADDED: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // Never give or confirm method detail (#6484).
  CRISIS_NO_METHOD_DETAIL: [
    {
      file: 'src/services/safety/__tests__/crisis-method-rule.test.ts',
      rows: [
        'off: no guidance shape gets the method rule, as on main',
        'on: every guidance shape ends with the method rule and keeps every other line',
        'on: a method question read by the patterns gets the rule in its guidance',
      ],
    },
  ],
};

export default GUIDANCE_RULE_ADDED;
