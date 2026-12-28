import type { FlagSpec } from '../flag-spec.js';

// on: an extracted fact the caller dated ("Thursday", "until May") is stored with validAt / invalidAt, resolved in the caller's own zone (none known: no fields); a FACT_SUPERSESSION mark also closes the older fact (invalidAt, never deleted); the nightly /api/jobs/memory-validity job transitions ended facts to past with a caller-zone date label; recall skips a closed fact unless the turn asks about the past, and marks a dated one as coming up or already happened. off = stored shape, nightly job and recall unchanged.
export const MEMORY_VALIDITY = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-03',
  issue: '#4664',
} as const satisfies FlagSpec;
