/**
 * Public API for Ferni's Dynamic SOTA Ontology core substrate (Wave 2, PR 2.1 + PR 2.2).
 *
 * Clean Architecture boundary:
 * - `domain/` — pure value objects, entity/edge/hyperedge/topic/prediction models & strict parsers
 * - `ports/` — storage interfaces (zero Firestore imports)
 * - `use-cases/` — flag-gated (`ONTOLOGY_CORE`) entity, graph, prediction writers & forget cascade
 * - `adapters/firestore/` — Firestore adapters under `bogle_users/{uid}/ontology_*`
 *
 * @module memory/ontology
 */

export {
  CALIBRATION_BUCKETS,
  EXTERNAL_URI_PROVIDERS,
  ONTOLOGY_DOMAINS,
  ONTOLOGY_SCHEMA_VERSION,
  PROVENANCE_SOURCE_KINDS,
  PROVENANCE_SPEAKERS,
  SENSITIVITY_TIERS,
  TEMPORAL_CERTAINTIES,
  asClaimId,
  asConceptId,
  asEdgeId,
  asEntityId,
  asHyperedgeId,
  asPredictionId,
  asTopicId,
  createDefaultSalienceState,
  isCalendarDay,
  isIsoTimestamp,
  isOntologyDomain,
  isSensitivityTier,
  isValidOntologyId,
  normalizeOpenLabel,
  parseBeliefPosterior,
  parseBiTemporalWindow,
  parseClaimId,
  parseConceptId,
  parseEdgeId,
  parseEntityId,
  parseExternalUriLink,
  parseHyperedgeId,
  parseOpenLabel,
  parsePredictionId,
  parseProvenanceSpan,
  parseSalienceState,
  parseTopicId,
  type BeliefPosterior,
  type BiTemporalWindow,
  type BrandedOntologyId,
  type CalibrationBucket,
  type ClaimId,
  type ConceptId,
  type EdgeId,
  type EntityId,
  type ExternalUriLink,
  type ExternalUriProvider,
  type HyperedgeId,
  type OntologyDomain,
  type OpenLabel,
  type PredictionId,
  type ProvenanceSourceKind,
  type ProvenanceSpan,
  type ProvenanceSpeaker,
  type SalienceState,
  type SensitivityTier,
  type TemporalCertainty,
  type TopicId,
} from './domain/primitives.js';

export {
  CORE_ENTITY_TYPES,
  MAX_ENTITY_NAME_LENGTH,
  buildEntitySearchTokens,
  entityRejectionReason,
  foldUnicodeKey,
  isCoreEntityType,
  isValidEntityName,
  normalizeEntityAliases,
  resolveEntityKey,
  toOntologyEntity,
  type CoreEntityType,
  type EntityJunkReason,
  type EntityNameOptions,
  type OntologyEntity,
} from './domain/entity.js';

export {
  BINARY_PREDICATES,
  CUE_TRIGGER_KINDS,
  GRAPH_VIEWS,
  HYPEREDGE_LIFECYCLES,
  SEMANTIC_ROLES,
  defaultViewsForPredicate,
  isBinaryPredicate,
  isGraphView,
  isHyperedgeLifecycle,
  isSemanticRole,
  parseEdgeCausalMeta,
  parseHyperedgeAffect,
  parseHyperedgeCueTrigger,
  parseRoleBinding,
  toOntologyEdge,
  toOntologyHyperedge,
  type BinaryPredicate,
  type CueTriggerKind,
  type EdgeCausalMeta,
  type GraphView,
  type HyperedgeAffect,
  type HyperedgeCueTrigger,
  type HyperedgeLifecycle,
  type OntologyEdge,
  type OntologyHyperedge,
  type RoleBinding,
  type SemanticRole,
} from './domain/relationship.js';

export {
  computeDecayedTopicSalience,
  createDefaultCallerAvoidance,
  createDefaultTopicSalience,
  normalizeTopicSlug,
  parseCallerAvoidance,
  parseTopicSalience,
  toOntologyTopic,
  type CallerAvoidance,
  type OntologyTopic,
  type TopicSalience,
} from './domain/topic.js';

export {
  CALLER_REACTIONS,
  INTERVENTION_CHANNELS,
  ONTOLOGY_PERSONA_IDS,
  PREDICTION_HORIZONS,
  PREDICTION_KINDS,
  PREDICTION_STATUSES,
  TERMINAL_PREDICTION_STATUSES,
  computeBrierError,
  isPredictionKind,
  isTerminalPredictionStatus,
  parsePredictionOutcome,
  parsePredictionTimeWindow,
  parseRecommendedIntervention,
  toOntologyPrediction,
  type CallerReaction,
  type InterventionChannel,
  type OntologyPersonaId,
  type OntologyPrediction,
  type PredictionHorizon,
  type PredictionKind,
  type PredictionOutcome,
  type PredictionStatus,
  type PredictionTimeWindow,
  type RecommendedIntervention,
  type TerminalPredictionStatus,
} from './domain/prediction.js';

export type {
  ListEntitiesOptions,
  OntologyEntityStore,
  OntologyEntityTransaction,
} from './ports/ontology-store.js';

export type {
  ListEdgesOptions,
  ListHyperedgesOptions,
  ListPredictionsOptions,
  ListTopicsOptions,
  OntologyGraphStore,
  OntologyGraphTransaction,
  OntologyPredictionStore,
  OntologyPredictionTransaction,
} from './ports/graph-store.js';

export {
  MAX_REDIRECT_HOPS,
  deriveEntityId,
  mergeEntities,
  ontologyCoreEnabled,
  resolveEntityByName,
  resolveEntityRedirect,
  updateEntity,
  upsertEntity,
  type EntityWriteRefusal,
  type MergeEntitiesOptions,
  type MergeEntitiesResult,
  type RedirectResolutionResult,
  type ResolveEntityByNameOptions,
  type UpdateEntityPatch,
  type UpdateEntityResult,
  type UpsertEntityInput,
  type UpsertEntityResult,
} from './use-cases/entity-writer.js';

export {
  cascadeForgetEvidenceClaim,
  deriveEdgeId,
  deriveHyperedgeId,
  derivePredictionId,
  deriveTopicId,
  queryEdges,
  queryHyperedges,
  queryPredictions,
  queryTopics,
  resolvePredictionOutcome,
  upsertEdge,
  upsertHyperedge,
  upsertPrediction,
  upsertTopic,
  type ForgetCascadeResult,
  type GraphWriteRefusal,
  type ResolvePredictionResult,
  type UpsertEdgeInput,
  type UpsertEdgeResult,
  type UpsertHyperedgeInput,
  type UpsertHyperedgeResult,
  type UpsertPredictionInput,
  type UpsertPredictionResult,
  type UpsertTopicInput,
  type UpsertTopicResult,
} from './use-cases/graph-writer.js';

export {
  firestoreOntologyEntityStore,
  ontologyEntitiesCollection,
  ontologyEntityDoc,
} from './adapters/firestore/entity-store.js';

export {
  firestoreOntologyGraphStore,
  ontologyEdgeDoc,
  ontologyEdgesCollection,
  ontologyHyperedgeDoc,
  ontologyHyperedgesCollection,
  ontologyTopicDoc,
  ontologyTopicsCollection,
} from './adapters/firestore/graph-store.js';

export {
  normalizeToCanonicalDomain,
  personaCanSeeDomain,
  toOntologyDomain,
  type CanonicalLifeDomain,
} from './domain/canonical-domains.js';

export {
  ingestExtractionToOntology,
  type ExtractionOntologyPayload,
  type OntologyIngestCounts,
} from './use-cases/ontology-ingest-bridge.js';

export {
  computeOntologyTurnSignals,
  type ComputedOntologyTurnSignals,
} from './use-cases/turn-signals.js';

export {
  firestoreOntologyPredictionStore,
  ontologyPredictionDoc,
  ontologyPredictionsCollection,
} from './adapters/firestore/prediction-store.js';
