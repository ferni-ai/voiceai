/**
 * Pure port interfaces for OntologyEdge, OntologyHyperedge, OntologyTopic, and
 * OntologyPrediction persistence and transactional forget cascades.
 *
 * Zero Firestore, vendor SDK, or infrastructure imports (memory-purity invariant).
 * Implemented by `adapters/firestore/{graph-store,prediction-store}.ts` in production.
 *
 * @module memory/ontology/ports/graph-store
 */

import type {
  ClaimId,
  EdgeId,
  EntityId,
  HyperedgeId,
  OntologyDomain,
  PredictionId,
  TopicId,
} from '../domain/primitives.js';
import type { OntologyPrediction, PredictionKind, PredictionStatus } from '../domain/prediction.js';
import type {
  GraphView,
  HyperedgeLifecycle,
  OntologyEdge,
  OntologyHyperedge,
} from '../domain/relationship.js';
import type { OntologyTopic } from '../domain/topic.js';

export interface ListEdgesOptions {
  readonly view?: GraphView;
  readonly entityId?: EntityId;
  readonly includeForgotten?: boolean;
  readonly limit?: number;
}

export interface ListHyperedgesOptions {
  readonly entityId?: EntityId;
  readonly lifecycle?: HyperedgeLifecycle;
  readonly includeForgotten?: boolean;
  readonly limit?: number;
}

export interface ListTopicsOptions {
  readonly domain?: OntologyDomain;
  readonly includeForgotten?: boolean;
  readonly limit?: number;
}

export interface ListPredictionsOptions {
  readonly kind?: PredictionKind;
  readonly status?: PredictionStatus;
  readonly entityId?: EntityId;
  readonly includeForgotten?: boolean;
  readonly limit?: number;
}

/** Read-before-write transactional handle for edges, hyperedges, and topics. */
export interface OntologyGraphTransaction {
  readonly isAccountErased: (userId: string) => Promise<boolean>;
  readonly getEdgeById: (userId: string, id: EdgeId) => Promise<OntologyEdge | null>;
  readonly listEdgesBySupportingClaim: (
    userId: string,
    claimId: ClaimId
  ) => Promise<OntologyEdge[]>;
  readonly saveEdge: (userId: string, edge: OntologyEdge) => void;
  readonly getHyperedgeById: (userId: string, id: HyperedgeId) => Promise<OntologyHyperedge | null>;
  readonly listHyperedgesByEvidenceClaim: (
    userId: string,
    claimId: ClaimId
  ) => Promise<OntologyHyperedge[]>;
  readonly saveHyperedge: (userId: string, hyperedge: OntologyHyperedge) => void;
  readonly getTopicById: (userId: string, id: TopicId) => Promise<OntologyTopic | null>;
  readonly getTopicBySlug: (userId: string, slug: string) => Promise<OntologyTopic | null>;
  readonly saveTopic: (userId: string, topic: OntologyTopic) => void;
}

/** Storage port for `OntologyEdge`, `OntologyHyperedge`, and `OntologyTopic` records. */
export interface OntologyGraphStore {
  readonly getEdgeById: (userId: string, id: EdgeId) => Promise<OntologyEdge | null>;
  readonly listEdges: (userId: string, opts?: ListEdgesOptions) => Promise<OntologyEdge[]>;
  readonly listEdgesBySupportingClaim: (
    userId: string,
    claimId: ClaimId
  ) => Promise<OntologyEdge[]>;
  readonly getHyperedgeById: (userId: string, id: HyperedgeId) => Promise<OntologyHyperedge | null>;
  readonly listHyperedges: (
    userId: string,
    opts?: ListHyperedgesOptions
  ) => Promise<OntologyHyperedge[]>;
  readonly listHyperedgesByEvidenceClaim: (
    userId: string,
    claimId: ClaimId
  ) => Promise<OntologyHyperedge[]>;
  readonly getTopicById: (userId: string, id: TopicId) => Promise<OntologyTopic | null>;
  readonly getTopicBySlug: (userId: string, slug: string) => Promise<OntologyTopic | null>;
  readonly listTopics: (userId: string, opts?: ListTopicsOptions) => Promise<OntologyTopic[]>;
  readonly runTransaction: <T>(fn: (tx: OntologyGraphTransaction) => Promise<T>) => Promise<T>;
}

/** Read-before-write transactional handle for `OntologyPrediction` records. */
export interface OntologyPredictionTransaction {
  readonly isAccountErased: (userId: string) => Promise<boolean>;
  readonly getById: (userId: string, id: PredictionId) => Promise<OntologyPrediction | null>;
  readonly listByEvidenceClaim: (userId: string, claimId: ClaimId) => Promise<OntologyPrediction[]>;
  readonly save: (userId: string, prediction: OntologyPrediction) => void;
}

/** Storage port for canonical `OntologyPrediction` records. */
export interface OntologyPredictionStore {
  readonly getById: (userId: string, id: PredictionId) => Promise<OntologyPrediction | null>;
  readonly listByUser: (
    userId: string,
    opts?: ListPredictionsOptions
  ) => Promise<OntologyPrediction[]>;
  readonly listByEvidenceClaim: (userId: string, claimId: ClaimId) => Promise<OntologyPrediction[]>;
  readonly runTransaction: <T>(fn: (tx: OntologyPredictionTransaction) => Promise<T>) => Promise<T>;
}
