/**
 * K-anonymous global MKB (`distinctCallers >= 10`, zero caller PII) and
 * user-custom concept promotion use-cases, both fail-closed on DAG cycles.
 *
 * Pure use-case module: zero Firestore imports.
 * Logs ONLY opaque IDs, counts, and enum reasons (zero PII).
 *
 * @module memory/ontology/use-cases/concept-promotion
 */

import { createLogger } from '../../../utils/safe-logger.js';
import { validateConceptDag, type OntologyConcept } from '../domain/concept.js';
import { ONTOLOGY_SCHEMA_VERSION } from '../domain/primitives.js';
import type { OntologyConceptStore } from '../ports/concept-store.js';
import {
  DEFAULT_GLOBAL_COHERENCE_THRESHOLD,
  DEFAULT_USER_COHERENCE_THRESHOLD,
  MIN_GLOBAL_DISTINCT_CALLERS,
  MIN_USER_INSTANCES,
  MIN_USER_SESSIONS,
  containsCallerPii,
  displayNameFromSlug,
  sanitizeGlobalConceptLabel,
} from './concept-clustering.js';
import {
  deriveConceptId,
  ontologyConceptEvolutionEnabled,
  type ConceptPromotionResult,
  type GlobalPromotionCandidate,
  type PromotionOptions,
  type UserPromotionCandidate,
} from './concept-evolution-types.js';

const log = createLogger({ module: 'ontology-concept-promotion' });
const MEMBER_UID_RE = /^[\w:.@+-]{1,200}$/;
const isValidMemberUserId = (userId: string): boolean =>
  MEMBER_UID_RE.test(userId) && !userId.includes('..');

/** Promotes a k-anonymous candidate into the global MKB (`distinctCallers >= 10`, zero PII, acyclic DAG). */
export async function promoteGlobalConcept(
  store: OntologyConceptStore,
  existingConcepts: readonly OntologyConcept[],
  candidate: GlobalPromotionCandidate,
  opts: PromotionOptions = {}
): Promise<ConceptPromotionResult> {
  if (!ontologyConceptEvolutionEnabled(opts.env)) return { ok: false, reason: 'disabled' };
  const blocked = opts.blockedPiiTerms ?? [];

  if (
    !Number.isSafeInteger(candidate.distinctCallers) ||
    candidate.distinctCallers < MIN_GLOBAL_DISTINCT_CALLERS
  ) {
    log.debug(
      { distinctCallers: candidate.distinctCallers, reason: 'k_anonymity_not_met' },
      'Blocked global concept promotion below k-anonymity threshold'
    );
    return { ok: false, reason: 'k_anonymity_not_met' };
  }
  if (candidate.semanticCoherence < DEFAULT_GLOBAL_COHERENCE_THRESHOLD) {
    return { ok: false, reason: 'coherence_too_low' };
  }
  const slug = sanitizeGlobalConceptLabel(candidate.label, blocked);
  if (!slug) {
    log.warn({ reason: 'pii_detected' }, 'Rejected global concept candidate containing PII');
    return { ok: false, reason: 'pii_detected' };
  }
  if (
    (candidate.displayName && containsCallerPii(candidate.displayName, blocked)) ||
    (candidate.description && containsCallerPii(candidate.description, blocked))
  ) {
    log.warn({ reason: 'pii_detected' }, 'Rejected global concept metadata containing PII');
    return { ok: false, reason: 'pii_detected' };
  }

  const nowIso = (opts.at ?? new Date()).toISOString();
  const conceptId = deriveConceptId('global_mkb', slug);
  if (
    existingConcepts.some(
      (c) => c.id === conceptId || (c.scope === 'global_mkb' && c.slug === slug)
    )
  ) {
    return { ok: false, reason: 'duplicate_concept' };
  }

  const concept: OntologyConcept = {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: conceptId,
    scope: 'global_mkb',
    ownerUserId: null,
    schemaEpoch: candidate.schemaEpoch ?? 1,
    slug,
    displayName: candidate.displayName?.trim() || displayNameFromSlug(slug),
    description:
      candidate.description?.trim() || `K-anonymous global concept in ${candidate.domain} domain.`,
    coreEntityType: candidate.coreEntityType,
    relations: candidate.relations,
    slots: candidate.slots ?? [],
    defaultDomain: candidate.domain,
    defaultSensitivity: candidate.sensitivity ?? 'ordinary',
    prototypeEmbedding: candidate.prototypeEmbedding,
    lifecycle: candidate.lifecycle ?? 'shadow',
    mergedIntoConceptId: null,
    splitIntoConceptIds: [],
    stats: {
      instanceCount: candidate.instanceCount,
      distinctCallers: candidate.distinctCallers,
      semanticCoherence: candidate.semanticCoherence,
      lastObservedAt: candidate.lastObservedAt,
    },
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (!validateConceptDag([...existingConcepts, concept]).valid) {
    log.warn(
      { conceptId: concept.id, reason: 'dag_cycle' },
      'Refused global concept promotion that would violate DAG acyclicity'
    );
    return { ok: false, reason: 'dag_cycle' };
  }

  await store.saveGlobalConcept(concept);
  log.info(
    { conceptId: concept.id, scope: 'global_mkb', epoch: concept.schemaEpoch },
    'Promoted k-anonymous global MKB concept'
  );
  return { ok: true, concept };
}

/** Promotes a recurring user-scoped concept (`instanceCount >= 3`, `distinctSessions >= 2`, acyclic DAG). */
export async function promoteUserConcept(
  store: OntologyConceptStore,
  userId: string,
  existingConcepts: readonly OntologyConcept[],
  candidate: UserPromotionCandidate,
  opts: PromotionOptions = {}
): Promise<ConceptPromotionResult> {
  if (!ontologyConceptEvolutionEnabled(opts.env)) return { ok: false, reason: 'disabled' };
  if (!isValidMemberUserId(userId)) return { ok: false, reason: 'not_member' };
  if (
    candidate.instanceCount < MIN_USER_INSTANCES ||
    candidate.distinctSessions < MIN_USER_SESSIONS
  ) {
    return { ok: false, reason: 'insufficient_support' };
  }
  if (candidate.semanticCoherence < DEFAULT_USER_COHERENCE_THRESHOLD) {
    return { ok: false, reason: 'coherence_too_low' };
  }

  const slug = sanitizeGlobalConceptLabel(candidate.label);
  if (!slug) return { ok: false, reason: 'invalid_label' };
  const forgotten = new Set((candidate.forgottenTopics ?? []).map((t) => t.trim().toLowerCase()));
  if (forgotten.has(slug) || forgotten.has(slug.replace(/-/g, ' '))) {
    return { ok: false, reason: 'forgotten_collision' };
  }

  const nowIso = (opts.at ?? new Date()).toISOString();
  const conceptId = deriveConceptId('user_custom', slug, userId);
  if (existingConcepts.some((c) => c.id === conceptId)) {
    return { ok: false, reason: 'duplicate_concept' };
  }

  const concept: OntologyConcept = {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: conceptId,
    scope: 'user_custom',
    ownerUserId: userId,
    schemaEpoch: 1,
    slug,
    displayName: candidate.displayName?.trim() || displayNameFromSlug(slug),
    description: candidate.description?.trim() || `Personal concept in ${candidate.domain} domain.`,
    coreEntityType: candidate.coreEntityType,
    relations: candidate.relations,
    slots: candidate.slots ?? [],
    defaultDomain: candidate.domain,
    defaultSensitivity: candidate.sensitivity ?? 'ordinary',
    prototypeEmbedding: candidate.prototypeEmbedding,
    lifecycle: 'shadow',
    mergedIntoConceptId: null,
    splitIntoConceptIds: [],
    stats: {
      instanceCount: candidate.instanceCount,
      distinctCallers: 1,
      semanticCoherence: candidate.semanticCoherence,
      lastObservedAt: candidate.lastObservedAt,
    },
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (!validateConceptDag([...existingConcepts, concept]).valid) {
    return { ok: false, reason: 'dag_cycle' };
  }

  await store.saveUserConcept(userId, concept);
  log.info({ uid: userId, conceptId: concept.id, scope: 'user_custom' }, 'Promoted user concept');
  return { ok: true, concept };
}
