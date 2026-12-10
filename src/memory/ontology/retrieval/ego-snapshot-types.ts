/**
 * Types, bounds constants, and snapshot projection helpers for `ontology_snapshots/ego_v2`
 * (PR 4.1, Wave 4). Pure domain/retrieval module: zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/retrieval/ego-snapshot-types
 */

import type { CoreEntityType, OntologyEntity } from '../domain/entity.js';
import type {
  InterventionChannel,
  OntologyPersonaId,
  OntologyPrediction,
  PredictionHorizon,
  PredictionKind,
  PredictionStatus,
  PredictionTimeWindow,
} from '../domain/prediction.js';
import type {
  ClaimId,
  ConceptId,
  EdgeId,
  EntityId,
  HyperedgeId,
  ONTOLOGY_SCHEMA_VERSION,
  OntologyDomain,
  PredictionId,
  SalienceState,
  SensitivityTier,
} from '../domain/primitives.js';
import type {
  BinaryPredicate,
  GraphView,
  HyperedgeAffect,
  HyperedgeCueTrigger,
  HyperedgeLifecycle,
  OntologyEdge,
  OntologyHyperedge,
  RoleBinding,
} from '../domain/relationship.js';

export const EGO_SNAPSHOT_DOC_ID = 'ego_v2' as const;
export const EGO_SNAPSHOT_MAX_BYTES = 100 * 1024;
export const EGO_SNAPSHOT_MAX_ENTITIES = 200;
export const EGO_SNAPSHOT_MAX_EDGES = 600;
export const EGO_SNAPSHOT_MAX_HYPEREDGES = 200;
export const EGO_SNAPSHOT_MAX_PREDICTIONS = 50;

export interface EgoTemporalBounds {
  readonly validFrom: string | null;
  readonly validTo: string | null;
  readonly eventDate: string | null;
  readonly recordedAt: string;
  readonly supersededAt: string | null;
}

export interface EgoSnapshotEntity {
  readonly id: EntityId;
  readonly type: CoreEntityType;
  readonly canonicalName: string;
  readonly aliases: readonly string[];
  readonly searchTokens: readonly string[];
  readonly domains: readonly OntologyDomain[];
  readonly sensitivity: SensitivityTier;
  readonly salience: SalienceState;
}

export interface EgoSnapshotEdge {
  readonly id: EdgeId;
  readonly sourceId: EntityId;
  readonly targetId: EntityId;
  readonly predicate: BinaryPredicate;
  readonly qualifier: string | null;
  readonly views: readonly GraphView[];
  readonly temporal: EgoTemporalBounds;
  readonly strength: number;
  readonly beliefMean: number;
  readonly beliefVariance: number;
  readonly valence: number;
  readonly domain: OntologyDomain;
  readonly sensitivity: SensitivityTier;
  readonly supportingClaimIds: readonly ClaimId[];
}

export interface EgoSnapshotHyperedge {
  readonly id: HyperedgeId;
  readonly eventConceptId: ConceptId;
  readonly trigger: string;
  readonly summary: string;
  readonly roles: readonly RoleBinding[];
  readonly temporal: EgoTemporalBounds;
  readonly lifecycle: HyperedgeLifecycle;
  readonly affect: HyperedgeAffect;
  readonly cueTrigger?: HyperedgeCueTrigger;
  readonly causalPrevIds: readonly HyperedgeId[];
  readonly causalNextIds: readonly HyperedgeId[];
  readonly evidenceClaimIds: readonly ClaimId[];
  readonly domain: OntologyDomain;
  readonly sensitivity: SensitivityTier;
  readonly beliefMean: number;
  readonly beliefVariance: number;
}

export interface EgoSnapshotPrediction {
  readonly id: PredictionId;
  readonly kind: PredictionKind;
  readonly horizon: PredictionHorizon;
  readonly summary: string;
  readonly targetEntityIds: readonly EntityId[];
  readonly targetHyperedgeIds: readonly HyperedgeId[];
  readonly evidenceClaimIds: readonly ClaimId[];
  readonly causalEdgeIds: readonly EdgeId[];
  readonly confidence: number;
  readonly beliefMean: number;
  readonly beliefVariance: number;
  readonly targetWindow: PredictionTimeWindow;
  readonly urgency: number;
  readonly expectedValue: number;
  readonly ownerPersonaId: OntologyPersonaId;
  readonly channel: InterventionChannel;
  readonly status: PredictionStatus;
  readonly domain: OntologyDomain;
  readonly sensitivity: SensitivityTier;
}

export interface EgoSnapshotV2 {
  readonly v: typeof ONTOLOGY_SCHEMA_VERSION;
  readonly id: typeof EGO_SNAPSHOT_DOC_ID;
  readonly userId: string;
  readonly compiledAt: string;
  readonly forgetGeneration: number;
  readonly entities: readonly EgoSnapshotEntity[];
  readonly edges: readonly EgoSnapshotEdge[];
  readonly hyperedges: readonly EgoSnapshotHyperedge[];
  readonly predictions: readonly EgoSnapshotPrediction[];
  readonly byteSize: number;
}

export function projectEntityToSnapshot(entity: OntologyEntity): EgoSnapshotEntity {
  return {
    id: entity.id,
    type: entity.type,
    canonicalName: entity.canonicalName.slice(0, 120),
    aliases: entity.aliases.slice(0, 8),
    searchTokens: entity.searchTokens.slice(0, 12),
    domains: entity.domains,
    sensitivity: entity.sensitivity,
    salience: entity.salience,
  };
}

export function projectEdgeToSnapshot(edge: OntologyEdge): EgoSnapshotEdge {
  return {
    id: edge.id,
    sourceId: edge.sourceId,
    targetId: edge.targetId,
    predicate: edge.predicate,
    qualifier: edge.qualifier,
    views: edge.views,
    temporal: {
      validFrom: edge.temporal.validFrom,
      validTo: edge.temporal.validTo,
      eventDate: edge.temporal.eventDate,
      recordedAt: edge.temporal.recordedAt,
      supersededAt: edge.temporal.supersededAt,
    },
    strength: edge.strength,
    beliefMean: edge.belief.mean,
    beliefVariance: edge.belief.variance,
    valence: edge.valence,
    domain: edge.domain,
    sensitivity: edge.sensitivity,
    supportingClaimIds: edge.supportingClaimIds.slice(0, 8),
  };
}

export function projectHyperedgeToSnapshot(hyp: OntologyHyperedge): EgoSnapshotHyperedge {
  const base: EgoSnapshotHyperedge = {
    id: hyp.id,
    eventConceptId: hyp.eventConceptId,
    trigger: hyp.trigger,
    summary: hyp.summary,
    roles: hyp.roles.slice(0, 12),
    temporal: {
      validFrom: hyp.temporal.validFrom,
      validTo: hyp.temporal.validTo,
      eventDate: hyp.temporal.eventDate,
      recordedAt: hyp.temporal.recordedAt,
      supersededAt: hyp.temporal.supersededAt,
    },
    lifecycle: hyp.lifecycle,
    affect: hyp.affect,
    causalPrevIds: hyp.causalPrevIds.slice(0, 8),
    causalNextIds: hyp.causalNextIds.slice(0, 8),
    evidenceClaimIds: hyp.evidenceClaimIds.slice(0, 8),
    domain: hyp.domain,
    sensitivity: hyp.sensitivity,
    beliefMean: hyp.belief.mean,
    beliefVariance: hyp.belief.variance,
  };
  return hyp.cueTrigger !== undefined ? { ...base, cueTrigger: hyp.cueTrigger } : base;
}

export function projectPredictionToSnapshot(pred: OntologyPrediction): EgoSnapshotPrediction {
  return {
    id: pred.id,
    kind: pred.kind,
    horizon: pred.horizon,
    summary: pred.summary,
    targetEntityIds: pred.targetEntityIds.slice(0, 8),
    targetHyperedgeIds: pred.targetHyperedgeIds.slice(0, 8),
    evidenceClaimIds: pred.evidenceClaimIds.slice(0, 8),
    causalEdgeIds: pred.causalEdgeIds.slice(0, 8),
    confidence: pred.confidence,
    beliefMean: pred.belief.mean,
    beliefVariance: pred.belief.variance,
    targetWindow: pred.targetWindow,
    urgency: pred.intervention.urgency,
    expectedValue: pred.intervention.expectedValue,
    ownerPersonaId: pred.intervention.ownerPersonaId,
    channel: pred.intervention.channel,
    status: pred.status,
    domain: pred.domain,
    sensitivity: pred.sensitivity,
  };
}
