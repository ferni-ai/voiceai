/**
 * Public barrel for the Intelligent Crisis Kernel (`src/safety/kernel/`).
 *
 * Re-exports the versioned wire contract, canonical crisis resource registry,
 * domain types, pure 5-state Crisis FSM, and durable session store port.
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
