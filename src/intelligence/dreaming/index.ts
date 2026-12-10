/**
 * Public API for Ferni's 3-Cadence Dreaming Engine (Wave 5, PR 5.1).
 *
 * Clean Architecture boundary:
 * - `domain/` — pure value objects, idempotency keys, and strict zero-PII `dream_runs` parser
 * - `ports/` — clean storage, safety, and cadence port interfaces (zero Firestore imports)
 * - `dream-gates.ts`, `micro-dream.ts`, `nightly-dream.ts`, `weekly-dream.ts`, `dream-runner.ts` —
 *   flag-gated (`FERNI_DREAMING`) fail-closed runtime (zero Firestore imports)
 * - `adapters/firestore/dream-runs-store.ts` — Firestore adapter under `bogle_users/{uid}/dream_runs`
 *
 * @module intelligence/dreaming
 */

export {
  DREAM_CADENCES,
  DREAM_DOMAINS,
  DREAM_RUN_STATUSES,
  DREAM_SCHEMA_VERSION,
  DREAM_SKIP_REASONS,
  EMPTY_DREAM_COUNTS,
  buildPeriodKey,
  createDreamRunCounts,
  deriveDreamRunId,
  isValidDreamRunId,
  isValidPeriodKey,
  sanitizeErrorName,
  toDreamRunRecord,
  type DreamCadence,
  type DreamDomain,
  type DreamRunCounts,
  type DreamRunRecord,
  type DreamRunStatus,
  type DreamSkipReason,
} from './domain/dream-types.js';

export type {
  ConceptEvolutionHookRequest,
  ConceptEvolutionHookResult,
  ContradictionResolution,
  CrossDomainSynthesisLink,
  DreamClaimItem,
  DreamEpisodeItem,
  DreamHyperedgeItem,
  DreamRunsStore,
  DreamRunsTransaction,
  DreamSafetyPort,
  DreamSafetySnapshot,
  EgoV2SnapshotPatch,
  EntityEdgeLinkUpdate,
  ExtractedCueTrigger,
  GoalMomentumUpdate,
  ListDreamRunsOptions,
  MicroDreamInput,
  MicroDreamPort,
  NightlyDreamInput,
  NightlyDreamPort,
  PrewarmTriggerRequest,
  RecurringMotif,
  TrajectoryShift,
  WeeklyConceptCandidate,
  WeeklyDreamInput,
  WeeklyDreamPort,
  WeeklyGoalTelemetry,
  WeeklyLifeArcSynthesis,
} from './ports/dream-ports.js';

export {
  NIGHTLY_WINDOW_END_HOUR,
  NIGHTLY_WINDOW_START_HOUR,
  checkDreamIdempotency,
  dreamingEnabled,
  evaluateSafetyGate,
  isValidDreamMemberId,
  isWithinNightlyLocalWindow,
  type IdempotencyCheckResult,
  type LocalWindowCheck,
  type SafetyGateOptions,
  type SafetyGateOutcome,
} from './dream-gates.js';

export {
  executeMicroDream,
  planMicroDream,
  type CadenceExecutionResult,
  type MicroDreamExecutionOptions,
  type MicroDreamPlan,
} from './micro-dream.js';

export {
  detectAndPlanContradictions,
  executeNightlyDream,
  synthesizeCrossDomainLinks,
  type NightlyDreamExecutionOptions,
} from './nightly-dream.js';

export {
  computeGoalMomentum,
  computeTrajectoryShifts,
  detectRecurringMotifs,
  executeWeeklyDream,
  type WeeklyDreamExecutionOptions,
} from './weekly-dream.js';

export {
  runDreamCadence,
  type DreamRunRequest,
  type DreamRunnerDeps,
  type DreamRunnerOptions,
  type DreamRunnerResult,
} from './dream-runner.js';

export {
  dreamRunDoc,
  dreamRunsCollection,
  firestoreDreamRunsStore,
} from './adapters/firestore/dream-runs-store.js';
