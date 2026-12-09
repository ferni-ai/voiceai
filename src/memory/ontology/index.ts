/**
 * Public API for Ferni's Dynamic SOTA Ontology core substrate (Wave 2, PR 2.1).
 *
 * Clean Architecture boundary:
 * - `domain/` — pure value objects, entity model, junk-entity guard (#1920), Unicode resolver (C2)
 * - `ports/` — storage interfaces (zero Firestore imports)
 * - `use-cases/` — flag-gated (`ONTOLOGY_CORE`) entity writer & transactional merge-with-redirect
 * - `adapters/firestore/` — Firestore adapter (`bogle_users/{uid}/ontology_entities`)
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
  foldedUnicodeTokens,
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

export type {
  ListEntitiesOptions,
  OntologyEntityStore,
  OntologyEntityTransaction,
} from './ports/ontology-store.js';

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
  firestoreOntologyEntityStore,
  ontologyEntitiesCollection,
  ontologyEntityDoc,
} from './adapters/firestore/entity-store.js';
