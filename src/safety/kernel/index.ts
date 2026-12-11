/**
 * Public barrel for the Intelligent Crisis Kernel (`src/safety/kernel/`).
 *
 * Re-exports the versioned wire contract, canonical crisis resource registry,
 * domain types, pure 5-state Crisis FSM, durable session store port, Tier 0
 * imminent reflex, Tier 1 C-SSRS semantic judge, Tier 1b cross-family
 * tie-breaker, Tier 2 multi-modal acoustic fusion, unified clinical response
 * modulator, and single public `createCrisisKernel` facade.
 *
 * @module safety/kernel
 */

export {
  AVATAR_MODES,
  AvatarModeSchema,
  buildCrisisStateEventV1,
  CRISIS_CATEGORIES,
  CRISIS_STATE_EVENT_V1_JSON_SCHEMA,
  CRISIS_STATES,
  CrisisCategorySchema,
  CrisisStateEventV1Schema,
  CrisisStateSchema,
  parseCrisisStateEventV1,
  PRIMARY_ACTIONS,
  PrimaryActionSchema,
  RESOURCE_CARD_MODES,
  ResourceCardModeSchema,
  UiDirectivesSchema,
} from '../contract/crisis-state-event.js';
export type { CrisisStateEventV1Input } from '../contract/crisis-state-event.js';

export {
  assertResourcesFresh,
  CRISIS_RESOURCES,
  resolveResourceRegion,
  selectResourcesFor,
  SPOKEN_DIGIT_FORMS,
} from '../resources/registry.js';
export type {
  CrisisResourceEntry,
  CrisisResourceId,
  ResourceRegion,
  ResourceSelection,
  ResourceSelectionInput,
} from '../resources/registry.js';

export type {
  AcousticProsodySummary,
  AvatarMode,
  CrisisAssessment,
  CrisisCategory,
  CrisisChannel,
  CrisisSessionState,
  CrisisSignalEvidence,
  CrisisState,
  CrisisStateEventV1,
  CrisisSubject,
  CrisisTransitionReason,
  CssrsLevel,
  PragmaticFrame,
  PrimaryAction,
  ResourceCardMode,
  TurnRiskInput,
  UiDirectives,
} from './types.js';

export {
  ACUTE_DEESCALATION_MIN_CALM_TURNS,
  createInitialCrisisSessionState,
  deriveUiDirectives,
  transitionCrisisState,
} from './state-machine.js';
export type { CrisisTransitionResult, InitialSessionOptions } from './state-machine.js';

export {
  createInMemoryCrisisSessionStore,
  createRedisFirestoreCrisisSessionStore,
  PersistedCrisisSessionStateSchema,
} from './session-store.js';
export type {
  CrisisFirestorePort,
  CrisisRedisPort,
  CrisisSessionMetadataExport,
  CrisisSessionSaveResult,
  CrisisSessionStore,
  CrisisStoreLogger,
  RedisFirestoreStoreOptions,
} from './session-store.js';

export { evaluateImminentReflex, hasSoftSafetyLexicalCue, normalizeForReflex } from './reflex.js';
export type { ReflexAssessment, ReflexOptions, ReflexRuleId } from './reflex.js';

export {
  DEFAULT_HISTORY_MAX_TURNS,
  DEFAULT_SEMANTIC_JUDGE_TIMEOUT_MS,
  packRoleIsolatedHistory,
  runSemanticJudge,
  SEMANTIC_JUDGE_SYSTEM_PROMPT,
  SemanticJudgeOutputSchema,
} from './semantic-judge.js';
export type {
  JudgeHistoryTurn,
  JudgeTurnRole,
  PackedHistoryTurn,
  SemanticJudgeFailureReason,
  SemanticJudgeInput,
  SemanticJudgeLogger,
  SemanticJudgeOptions,
  SemanticJudgeOutput,
  SemanticJudgePort,
  SemanticJudgeRequest,
  SemanticJudgeResult,
} from './semantic-judge.js';

export {
  assertDistinctModelFamilies,
  DistinctModelFamilyError,
  evaluateTextRisk,
  shouldInvokeTieBreaker,
  TIE_BREAKER_CONFIDENCE_THRESHOLD,
} from './tie-breaker.js';
export type {
  TextRiskEvaluation,
  TextRiskEvaluatorInput,
  TextRiskEvaluatorOptions,
  TextRiskPorts,
  TextRiskResolutionSource,
  TextRiskTelemetry,
} from './tie-breaker.js';

export {
  fuseAcousticEvidence,
  MAX_AMPLIFY_LOG_ODDS,
  MAX_DAMPEN_LOG_ODDS,
  MIN_ACOUSTIC_CONFIDENCE,
} from './multimodal-fusion.js';
export type {
  AcousticBiomarkerFrame,
  AcousticFusionAction,
  AcousticFusionResult,
  AcousticFusionTelemetry,
} from './multimodal-fusion.js';

export { compileClinicalModulation } from '../response/modulator.js';
export type {
  ClinicalModulation,
  ModulationMode,
  ModulationOptions,
  ModulatorAssessmentInput,
  ResponseDirectiveAction,
} from '../response/modulator.js';

export { createCrisisKernel, CRISIS_KERNEL_MODES, resolveCrisisKernelMode } from './kernel.js';
export type {
  CrisisKernel,
  CrisisKernelAssessment,
  CrisisKernelDeps,
  CrisisKernelLogger,
  CrisisKernelMode,
  CrisisKernelTelemetry,
  TurnContext,
} from './kernel.js';
