/**
 * Registers the after-call life-outcome ledger task (services/outcomes/after-call-outcome.ts).
 * LIFE_OUTCOME_LEDGER=on turns it on; off, the task returns immediately without I/O.
 * Imported for its side effect by agents/after-call-register.ts.
 *
 * @module agents/life-outcome-register
 */
import { LIFE_OUTCOME_TASK, recordLifeOutcomeAfterCall } from '../services/outcomes/index.js';
import { registerAfterCallTask } from '../services/session/after-call-tasks.js';

registerAfterCallTask(LIFE_OUTCOME_TASK, (ctx) => recordLifeOutcomeAfterCall(ctx), {
  timeoutMs: 15_000,
});
