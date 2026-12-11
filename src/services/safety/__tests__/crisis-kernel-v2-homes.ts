/**
 * Crisis-lane flags that gate the standalone Crisis Kernel v2 facade (`src/safety/kernel/kernel.ts`)
 * before it is wired into live call pipelines. Neither the six legacy readers nor `SHOWN_ON` invoke
 * the facade yet. This home is open only to flags whose named rows drive `createCrisisKernel` and
 * `resolveCrisisKernelMode` directly across `off | shadow | canary | live`, proving byte-identical
 * no-op parity when `off`, clean gating for `shadow`/`canary`, acute 911/988 script compilation and
 * acoustic downgrade refusal on Tier 0 reflex, stateful escalation, and strict zero-PII isolation.
 *
 * The census (`crisis-all-flags-never-lower.test.ts`) checks that each named file exists and holds
 * each title as an `it()` or `test()` call, as for `MEMORY_ONLY`.
 */

import type { MemoryOnlyRow } from './crisis-flag-homes.js';

export const KERNEL_V2_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  CRISIS_KERNEL_V2: [
    {
      file: 'src/safety/kernel/__tests__/kernel.test.ts',
      rows: [
        'defaults to off and parses all valid CRISIS_KERNEL_V2 modes safely',
        'returns byte-identical no-op parity in off mode with 0 store and 0 LLM calls',
        'short-circuits Tier 0 reflex with 0 LLM calls, compiles acute script, and emits CrisisStateEventV1',
        'supports shadow and canary mode gating cleanly',
        'tracks full stateful escalation none -> elevated -> acute -> post_crisis_deescalation across turns',
        'isolates store & emitter failures and proves strict zero-PII across logs, events, and telemetry',
      ],
    },
  ],
};
