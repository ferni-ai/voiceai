/**
 * Staged Wave 2 PR 2.4 public surface: bidirectional legacy mappers, external source-record
 * ports, and the Apple Health v2 Firestore daily-totals adapter.
 *
 * Re-exported from `src/memory/ontology/index.ts` to keep `index.ts` compact (`<= 300` lines).
 *
 * @module memory/ontology/mappers-and-ports
 */

export {
  appleHealthDailyCollection,
  firestoreAppleHealthDailyStore,
} from './adapters/firestore/apple-health-daily-store.js';

export {
  ontologyMappersEnabled,
  type MappedClaimProjection,
  type MappedEntityDraft,
  type MapperRefusal,
} from './mapping/shared.js';

export {
  ontologyToWorldFact,
  worldFactToOntology,
  type WorldFactForwardResult,
  type WorldFactRecord,
} from './mapping/world-facts.js';
export type {
  WorldFactOntologyBundle,
  WorldFactReverseResult,
} from './mapping/world-facts-reverse.js';

export {
  lifeDataToOntology,
  ontologyToLifeData,
  type LifeDataForwardResult,
  type LifeDataOntologyProjection,
  type LifeDataRecordInput,
  type LifeDataReverseResult,
  type LifeGoalRecord,
  type LifeMilestoneRecord,
  type MilestoneBudgetRecord,
  type RetirementPlanRecord,
} from './mapping/life-data.js';

export {
  mindModelToOntology,
  ontologyToMindModel,
  type MindModelForwardResult,
  type MindModelOntologyProjection,
  type MindModelRecord,
  type MindModelReverseResult,
  type MindMomentRecord,
  type MindPatternKind,
  type MindPatternRecord,
  type MindSensitivityRecord,
  type MindToldRecord,
} from './mapping/mind-model.js';

export {
  activityToOntology,
  ontologyToActivity,
  type ActivityForwardResult,
  type ActivityLedgerKind,
  type ActivityLedgerRecord,
  type ActivityLedgerState,
  type ActivityOntologyProjection,
  type ActivityReverseResult,
} from './mapping/activity.js';

export {
  MASKED_CALENDAR_TITLE,
  isSensitiveCalendarTitle,
  maskSensitiveCalendarTitle,
  readEphemeralCalendarHyperedges,
  type CalendarProvider,
  type CalendarReadOptions,
  type CalendarReadResult,
  type CalendarSourcePort,
  type CalendarWindowQuery,
  type EphemeralCalendarItem,
  type RawCalendarEvent,
} from './ports/calendar.js';

export {
  resolveContactExternalUriLinks,
  type ContactsLookupQuery,
  type ContactsProvider,
  type ContactsResolveOptions,
  type ContactsResolveResult,
  type ContactsSourcePort,
  type RawContactRecord,
  type ResolvedContactLink,
} from './ports/contacts.js';

export {
  APPLE_HEALTH_RETENTION_DAYS,
  appleHealthV2Enabled,
  disconnectAppleHealthV2,
  ingestAppleHealthV2DailyTotals,
  parseAppleHealthV2DailyTotals,
  readWellnessSignals,
  wellnessSignalsEnabled,
  type AppleHealthDailyStorePort,
  type AppleHealthDailyTotals,
  type AppleHealthDisconnectResult,
  type AppleHealthIngestResult,
  type DailyTotalsParseResult,
  type DerivedWellnessSignal,
  type WellnessSignalKind,
  type WellnessSignalsResult,
  type WhoopDailyStorePort,
  type WhoopDailyTotals,
} from './ports/wellness.js';

export {
  readLiveFinanceTotals,
  type CategoryAggregateTotal,
  type FinanceTotalsSummary,
  type LiveFinanceAggregatePayload,
  type PlaidLiveTotalsPort,
  type PlaidPortOutcome,
  type ReadLiveFinanceOptions,
  type ReadLiveFinanceResult,
} from './ports/finance.js';

export {
  readGmailErrandCandidates,
  readSpotifyMediaSignals,
  type GmailErrandCandidate,
  type GmailMetadataSourcePort,
  type GmailReadResult,
  type GmailThreadMetadata,
  type SpotifyArtifactSignal,
  type SpotifyListeningSummary,
  type SpotifyReadResult,
  type SpotifySourcePort,
  type TransientAffectSignal,
} from './ports/media.js';
