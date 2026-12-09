/**
 * Clean Architecture port contracts for the 3-cadence Dreaming Engine.
 *
 * Pure interfaces: zero Firestore or vendor SDK imports.
 *
 * @module intelligence/dreaming/ports/dream-ports
 */

import type { DreamCadence, DreamDomain, DreamRunRecord } from '../domain/dream-types.js';

/** Safety & forget state snapshot evaluated fail-closed before any cadence runs. */
export interface DreamSafetySnapshot {
  readonly isAccountErased: boolean;
  readonly isCrisisActive: boolean;
  readonly isMinorHoldActive: boolean;
  readonly isUserOptedOut: boolean;
  /** Persisted `memory_state/forgotten.generation`; `null` signals unreadable -> fail closed. */
  readonly forgetGeneration: number | null;
}

export interface DreamSafetyPort {
  readSafetyState(userId: string): Promise<DreamSafetySnapshot>;
}

export interface ListDreamRunsOptions {
  readonly cadence?: DreamCadence;
  readonly limit?: number;
}

export interface DreamRunsTransaction {
  isAccountErased(userId: string): Promise<boolean>;
  getById(userId: string, runId: string): Promise<DreamRunRecord | null>;
  save(userId: string, record: DreamRunRecord): void;
}

export interface DreamRunsStore {
  getById(userId: string, runId: string): Promise<DreamRunRecord | null>;
  listRecent(userId: string, opts?: ListDreamRunsOptions): Promise<DreamRunRecord[]>;
  runTransaction<T>(fn: (tx: DreamRunsTransaction) => Promise<T>): Promise<T>;
}

// ---------------------------------------------------------------------------
// Micro-Dream (Post-Call T+2-5m) Port Contracts
// ---------------------------------------------------------------------------

export interface DreamClaimItem {
  readonly id: string;
  readonly subjectId: string;
  readonly objectEntityId: string | null;
  readonly attribute: string;
  readonly normalizedValueHash: string;
  readonly domain: DreamDomain;
  readonly speaker: 'caller' | 'persona' | 'callee' | 'external_source' | 'system_inference';
  readonly epistemicState:
    | 'asserted'
    | 'corroborated'
    | 'hypothesized'
    | 'contested'
    | 'superseded'
    | 'retracted'
    | 'quarantined';
  readonly confidence: number;
  readonly variance: number;
  readonly recordedAt: string;
  readonly validFrom: string | null;
  readonly validTo: string | null;
  readonly editedByUser: boolean;
  readonly contradictsIds: readonly string[];
  readonly forgottenAt: string | null;
}

export interface DreamHyperedgeItem {
  readonly id: string;
  readonly eventConceptId: string;
  readonly participantEntityIds: readonly string[];
  readonly domain: DreamDomain;
  readonly lifecycle: 'planned' | 'upcoming' | 'ongoing' | 'happened' | 'cancelled' | 'postponed';
  readonly recordedAt: string;
  readonly cueTrigger?: {
    readonly kind:
      | 'date_before'
      | 'date_after'
      | 'event_completed'
      | 'next_call'
      | 'place_arrival'
      | 'topic_mentioned';
    readonly fireAt: string | null;
    readonly firedAt: string | null;
    readonly cancelledAt: string | null;
  };
  readonly forgottenAt: string | null;
}

export interface MicroDreamInput {
  readonly callId: string;
  readonly endedAtIso: string;
  readonly claims: readonly DreamClaimItem[];
  readonly hyperedges: readonly DreamHyperedgeItem[];
}

export interface EntityEdgeLinkUpdate {
  readonly sourceEntityId: string;
  readonly targetEntityId: string;
  readonly relationKind: 'claim_relation' | 'co_participant';
  readonly domain: DreamDomain;
  readonly evidenceId: string;
}

export interface ExtractedCueTrigger {
  readonly sourceId: string;
  readonly sourceKind: 'hyperedge' | 'claim';
  readonly triggerKind:
    | 'date_before'
    | 'date_after'
    | 'event_completed'
    | 'next_call'
    | 'place_arrival'
    | 'topic_mentioned';
  readonly fireAt: string | null;
  readonly domain: DreamDomain;
}

/** Compact, zero-PII incremental patch emitted to `ego_v2` snapshot port. */
export interface EgoV2SnapshotPatch {
  readonly callId: string;
  readonly forgetGeneration: number;
  readonly touchedEntityIds: readonly string[];
  readonly addedClaimIds: readonly string[];
  readonly addedHyperedgeIds: readonly string[];
  readonly activeCueCount: number;
  readonly patchedAtIso: string;
}

export interface MicroDreamPort {
  loadCallReplay(userId: string, callId: string): Promise<MicroDreamInput>;
  applyEntityEdgeLinks(userId: string, updates: readonly EntityEdgeLinkUpdate[]): Promise<number>;
  recordCueTriggers(userId: string, triggers: readonly ExtractedCueTrigger[]): Promise<number>;
  emitEgoV2Patch(userId: string, patch: EgoV2SnapshotPatch): Promise<boolean>;
}

// ---------------------------------------------------------------------------
// Deep Nightly Dream (Caller-Local 02:00-04:00) Port Contracts
// ---------------------------------------------------------------------------

export interface DreamEpisodeItem {
  readonly id: string;
  readonly sessionId: string;
  readonly occurredAt: string;
  readonly domains: readonly DreamDomain[];
  readonly entityIds: readonly string[];
  readonly emotionTags: readonly string[];
  readonly valence: number;
  readonly forgottenAt: string | null;
}

export interface NightlyDreamInput {
  readonly episodes: readonly DreamEpisodeItem[];
  readonly activeClaims: readonly DreamClaimItem[];
}

export interface ContradictionResolution {
  readonly action: 'supersede' | 'flag_contested';
  readonly winnerClaimId: string | null;
  readonly supersededClaimId: string | null;
  readonly claimIds: readonly [string, string];
  readonly preserveHistory: true;
  readonly reason: 'newer_higher_confidence' | 'high_confidence_conflict' | 'user_edited_protected';
}

export interface CrossDomainSynthesisLink {
  readonly fromDomain: DreamDomain;
  readonly toDomain: DreamDomain;
  readonly sharedEntityIds: readonly string[];
  readonly episodeIds: readonly string[];
  readonly claimIds: readonly string[];
  readonly coOccurrenceCount: number;
  readonly hypothesisConfidence: number;
}

export interface PrewarmTriggerRequest {
  readonly periodKey: string;
  readonly forgetGeneration: number;
  readonly targetArtifacts: readonly ('call_sheet' | 'ego_v2')[];
  readonly contradictionsHealed: number;
  readonly crossDomainLinksFound: number;
  readonly requestedAtIso: string;
}

export interface NightlyDreamPort {
  loadNightlyInputs(
    userId: string,
    opts: { readonly periodKey: string; readonly nowIso: string }
  ): Promise<NightlyDreamInput>;
  applyContradictionResolutions(
    userId: string,
    resolutions: readonly ContradictionResolution[]
  ): Promise<number>;
  recordCrossDomainLinks(
    userId: string,
    links: readonly CrossDomainSynthesisLink[]
  ): Promise<number>;
  triggerPrewarm(userId: string, request: PrewarmTriggerRequest): Promise<boolean>;
}

// ---------------------------------------------------------------------------
// Weekly Schema & Life-Arc Dream Port Contracts
// ---------------------------------------------------------------------------

export interface WeeklyGoalTelemetry {
  readonly goalEntityId: string;
  readonly domain: DreamDomain;
  readonly completedCount: number;
  readonly slippedCount: number;
  readonly activeWeeks: number;
  readonly forgottenAt: string | null;
}

export interface WeeklyConceptCandidate {
  readonly normalizedLabel: string;
  readonly domain: DreamDomain;
  readonly instanceCount: number;
  readonly distinctSessions: number;
}

export interface WeeklyDreamInput {
  readonly episodes: readonly DreamEpisodeItem[];
  readonly goals: readonly WeeklyGoalTelemetry[];
  readonly openLabelCandidates: readonly WeeklyConceptCandidate[];
}

export interface TrajectoryShift {
  readonly domain: DreamDomain;
  readonly earlierMeanValence: number;
  readonly recentMeanValence: number;
  readonly delta: number;
  readonly direction: 'rising' | 'declining' | 'stabilizing';
}

export interface RecurringMotif {
  readonly domain: DreamDomain;
  readonly tag: string;
  readonly distinctWeeks: number;
  readonly occurrenceCount: number;
}

export interface GoalMomentumUpdate {
  readonly goalEntityId: string;
  readonly domain: DreamDomain;
  readonly completionRate: number;
  readonly momentum: 'accelerating' | 'steady' | 'stalled' | 'at_risk';
}

export interface WeeklyLifeArcSynthesis {
  readonly periodKey: string;
  readonly forgetGeneration: number;
  readonly trajectoryShifts: readonly TrajectoryShift[];
  readonly motifs: readonly RecurringMotif[];
  readonly goalMomentum: readonly GoalMomentumUpdate[];
  readonly synthesizedAtIso: string;
}

export interface ConceptEvolutionHookRequest {
  readonly periodKey: string;
  readonly forgetGeneration: number;
  readonly candidateCount: number;
  readonly domains: readonly DreamDomain[];
  readonly requestedAtIso: string;
}

export interface ConceptEvolutionHookResult {
  readonly invoked: boolean;
  readonly candidatesEvaluated: number;
}

export interface WeeklyDreamPort {
  loadWeeklyInputs(
    userId: string,
    opts: { readonly periodKey: string; readonly nowIso: string }
  ): Promise<WeeklyDreamInput>;
  recordLifeArcSynthesis(userId: string, synthesis: WeeklyLifeArcSynthesis): Promise<boolean>;
  invokeConceptEvolution(
    userId: string,
    request: ConceptEvolutionHookRequest
  ): Promise<ConceptEvolutionHookResult>;
}
