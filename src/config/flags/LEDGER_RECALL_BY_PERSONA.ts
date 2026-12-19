import type { FlagSpec } from '../flag-spec.js';

// on: life ledger recall filters personaId in the Firestore query and pages past retracted and superseded facts (agents/personas/ledger-recall-query.ts), so other personas' newer facts no longer crowd a persona's older ones out. Needs the composite index persona_told (personaId ASC, saidAt DESC); while it is not live the query fails with FAILED_PRECONDITION and recall falls back to the old read with a warning. Off: the old read, as on main. Create the index (dev, then prod) and drop its PENDING_INDEXES entry before turning this on.
export const LEDGER_RECALL_BY_PERSONA = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-04',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4609',
  context:
    'Create the persona_told index in dev, turn on in dev; promote once recall in dev shows no FAILED_PRECONDITION fallback, then the same in prod.',
} as const satisfies FlagSpec;
