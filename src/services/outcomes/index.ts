/**
 * Public entrypoint for the live Life-Outcome Ledger & voice micro check-in loop.
 *
 * @module services/outcomes
 */
export { LIFE_OUTCOME_TASK, recordLifeOutcomeAfterCall } from './after-call-outcome.js';
export { checkInWordsHeld, recordCheckInOutcome } from './check-in-ledger.js';
export {
  hasCheckinPrompted,
  markCheckinPrompted,
  readCheckinState,
  type CheckinState,
} from './checkin-state-store.js';
export {
  evaluateMicroCheckinSchedule,
  type CheckinReadinessSnapshot,
  type MicroCheckinQuestion,
} from './outcome-micro-checkin.js';
