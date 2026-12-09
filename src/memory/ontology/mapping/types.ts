/**
 * Structural legacy record types and ontology projection contracts for Wave 2 PR 2.4
 * bidirectional mappers (`world_facts`, `life_data`, `mind_model`, `activity`).
 *
 * Uses structural TypeScript interfaces rather than importing `src/intelligence/*` or
 * `src/services/stores/*` so `src/memory/ontology/` stays strictly layer-pure (`L3:memory`).
 *
 * @module memory/ontology/mapping/types
 */

import type { OntologyEdge, OntologyHyperedge } from '../domain/relationship.js';
import type { OntologyTopic } from '../domain/topic.js';
import type { MappedClaimProjection, MappedEntityDraft, MapperRefusal } from './shared.js';

// ─── world_facts (TemporalFact) ────────────────────────────────────────────────────

export interface WorldFactRecord {
  readonly id: string;
  readonly subject: string;
  readonly subjectKind: 'person' | 'self' | 'goal' | 'situation';
  readonly subjectKey: string;
  readonly relation?: string;
  readonly attribute: string;
  readonly value: string;
  readonly eventDate?: string;
  readonly since?: string;
  readonly observedAt: string;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly confidence: number;
  readonly source: {
    readonly kind: 'summary' | 'turn' | 'app';
    readonly sessionId: string;
    readonly quote?: string;
  };
  readonly by?: 'caller' | 'ferni';
  readonly replaces?: { readonly attribute: string; readonly priorValue?: string };
  readonly supersededBy?: string;
  readonly supersedes?: readonly string[];
  readonly replaced?: string;
  readonly forgottenAt?: string;
  readonly wrong?: boolean;
  readonly raisedOn?: string;
  readonly raisedAs?: string;
  readonly raisedIn?: string;
}

export interface WorldFactOntologyBundle {
  readonly sourceFactId: string;
  readonly subjectKind: WorldFactRecord['subjectKind'];
  readonly subjectName: string;
  readonly relation?: string;
  readonly entity: MappedEntityDraft;
  readonly claim: MappedClaimProjection | null;
  readonly eventHyperedge: OntologyHyperedge | null;
  readonly avoidedTopic: OntologyTopic | null;
}

export type WorldFactForwardResult =
  | { readonly ok: true; readonly bundle: WorldFactOntologyBundle }
  | { readonly ok: false; readonly reason: MapperRefusal };

export type WorldFactReverseResult =
  | { readonly ok: true; readonly fact: WorldFactRecord }
  | { readonly ok: false; readonly reason: MapperRefusal };

// ─── LifeDataStore ─────────────────────────────────────────────────────────────────

export interface LifeMilestoneRecord {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly category: string;
  readonly targetDate?: Date | string;
  readonly status: 'dreaming' | 'planning' | 'in-progress' | 'completed' | 'postponed';
  readonly budget?: number;
  readonly notes: string;
  readonly createdAt: Date | string;
  readonly updatedAt: Date | string;
}

export interface LifeGoalRecord {
  readonly id: string;
  readonly userId: string;
  readonly title: string;
  readonly description?: string;
  readonly category: string;
  readonly timeframe: string;
  readonly startDate: Date | string;
  readonly targetDate?: Date | string;
  readonly status: 'not-started' | 'in-progress' | 'on-track' | 'at-risk' | 'completed' | 'abandoned';
  readonly progressPercent: number;
  readonly targetValue?: number;
  readonly currentValue?: number;
  readonly unit?: string;
  readonly notes: string;
  readonly createdAt: Date | string;
  readonly updatedAt: Date | string;
}

export interface RetirementPlanRecord {
  readonly id: string;
  readonly userId: string;
  readonly targetAge: number;
  readonly currentAge: number;
  readonly style: string;
  readonly monthlyIncomeGoal: number;
  readonly currentSavings: number;
  readonly savingsProgress: number;
  readonly createdAt: Date | string;
  readonly updatedAt: Date | string;
}

export interface MilestoneBudgetRecord {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly totalBudget: number;
  readonly spent: number;
  readonly remaining: number;
  readonly linkedMilestoneId?: string;
  readonly createdAt: Date | string;
  readonly updatedAt: Date | string;
}

export type LifeDataRecordInput =
  | { readonly kind: 'milestone'; readonly record: LifeMilestoneRecord }
  | { readonly kind: 'goal'; readonly record: LifeGoalRecord }
  | { readonly kind: 'retirement'; readonly record: RetirementPlanRecord }
  | { readonly kind: 'budget'; readonly record: MilestoneBudgetRecord };

export interface LifeDataOntologyProjection {
  readonly kind: LifeDataRecordInput['kind'];
  readonly sourceId: string;
  readonly entity: MappedEntityDraft;
  readonly claims: readonly MappedClaimProjection[];
  readonly edges: readonly OntologyEdge[];
  readonly hyperedges: readonly OntologyHyperedge[];
  readonly rawTransactionDocsCopied: 0;
}

export type LifeDataForwardResult =
  | { readonly ok: true; readonly projection: LifeDataOntologyProjection }
  | { readonly ok: false; readonly reason: MapperRefusal };

export type LifeDataReverseResult =
  | { readonly ok: true; readonly record: LifeDataRecordInput }
  | { readonly ok: false; readonly reason: MapperRefusal };

// ─── mind_model ────────────────────────────────────────────────────────────────────

export type MindPatternKind = 'coping' | 'feeling' | 'support' | 'care';

export interface MindMomentRecord {
  readonly sessionId: string;
  readonly at: string;
  readonly cue: string;
}

export interface MindPatternRecord {
  readonly key: string;
  readonly kind: MindPatternKind;
  readonly statement: string;
  readonly moments: readonly MindMomentRecord[];
  readonly contradictions: number;
  readonly confidence: number;
  readonly lastSeen: string;
}

export interface MindSensitivityRecord {
  readonly topic: string;
  readonly how: string;
  readonly at: string;
}

export interface MindToldRecord {
  readonly topic: string;
  readonly at: string;
}

export interface MindModelRecord {
  readonly userId: string;
  readonly version: 1;
  readonly calls: number;
  readonly toldFerni: readonly MindToldRecord[];
  readonly patterns: readonly MindPatternRecord[];
  readonly current?: { readonly state: string; readonly at: string; readonly until: string };
  readonly sensitivities: readonly MindSensitivityRecord[];
  readonly rejected?: ReadonlyArray<{ readonly key: string; readonly statement: string }>;
  readonly rejectedSensitivities?: readonly string[];
  readonly updatedAt: string;
}

export interface MindModelOntologyProjection {
  readonly userId: string;
  readonly calls: number;
  readonly updatedAt: string;
  readonly patternClaims: readonly MappedClaimProjection[];
  readonly toldClaims: readonly MappedClaimProjection[];
  readonly rejectedClaims: readonly MappedClaimProjection[];
  readonly patternEdges: readonly OntologyEdge[];
  readonly sensitivityTopics: readonly OntologyTopic[];
  readonly currentStateClaim: MappedClaimProjection | null;
  readonly rejectedSensitivities: readonly string[];
}

export type MindModelForwardResult =
  | { readonly ok: true; readonly projection: MindModelOntologyProjection }
  | { readonly ok: false; readonly reason: MapperRefusal };

export type MindModelReverseResult =
  | { readonly ok: true; readonly model: MindModelRecord }
  | { readonly ok: false; readonly reason: MapperRefusal };

// ─── Activity Ledger (#2959) ───────────────────────────────────────────────────────

export type ActivityLedgerKind = 'call' | 'text' | 'email' | 'reminder' | 'promise' | 'errand';
export type ActivityLedgerState =
  | 'asked'
  | 'confirmed'
  | 'scheduled'
  | 'in_progress'
  | 'done'
  | 'failed'
  | 'cancelled';

export interface ActivityLedgerRecord {
  readonly id: string;
  readonly v: number;
  readonly kind: ActivityLedgerKind;
  readonly subject: {
    readonly contactId?: string;
    readonly name: string;
    readonly relationship?: string;
  };
  readonly asked: { readonly at: string; readonly sessionId: string; readonly words?: string };
  readonly state: ActivityLedgerState;
  readonly reason?: string;
  readonly scheduledFor?: string;
  readonly outcome?: {
    readonly status: string;
    readonly summary?: string;
    readonly theySaid?: string;
    readonly actionItems: readonly string[];
  };
  readonly links: Readonly<Record<string, string | undefined>>;
  readonly source: string;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ActivityOntologyProjection {
  readonly activityId: string;
  readonly kind: ActivityLedgerKind;
  readonly state: ActivityLedgerState;
  readonly subjectEntity: MappedEntityDraft;
  readonly commitmentEntity: MappedEntityDraft;
  readonly commitEdge: OntologyEdge;
  readonly hyperedge: OntologyHyperedge;
  readonly quarantinedCalleeClaim: MappedClaimProjection | null;
  readonly metadata: Readonly<{
    readonly source: string;
    readonly revision: number;
    readonly reason?: string;
    readonly links: Readonly<Record<string, string | undefined>>;
    readonly subjectName: string;
    readonly contactId?: string;
    readonly relationship?: string;
    readonly askedSessionId: string;
    readonly askedAt: string;
    readonly askedWords?: string;
    readonly outcomeStatus?: string;
    readonly outcomeSummary?: string;
    readonly outcomeActionItems?: readonly string[];
    readonly createdAt: string;
    readonly updatedAt: string;
  }>;
}

export type ActivityForwardResult =
  | { readonly ok: true; readonly projection: ActivityOntologyProjection }
  | { readonly ok: false; readonly reason: MapperRefusal };

export type ActivityReverseResult =
  | { readonly ok: true; readonly activity: ActivityLedgerRecord }
  | { readonly ok: false; readonly reason: MapperRefusal };
