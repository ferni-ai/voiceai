/**
 * Flag-gated use cases for OntologyEdge, OntologyHyperedge, and OntologyTopic.
 * Re-exports OntologyPrediction use cases and `cascadeForgetEvidenceClaim`.
 *
 * Strictly gated by `ONTOLOGY_CORE` (off -> zero reads/writes). Zero Firestore imports.
 * Emits zero-PII structured logs only.
 *
 * @module memory/ontology/use-cases/graph-writer
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import type { OntologyEdge, OntologyHyperedge } from '../domain/relationship.js';
import { normalizeTopicSlug, type OntologyTopic } from '../domain/topic.js';
import type {
  ListEdgesOptions,
  ListHyperedgesOptions,
  ListTopicsOptions,
  OntologyGraphStore,
} from '../ports/graph-store.js';
import { isValidMemberUserId, ontologyCoreEnabled } from './entity-redirect.js';
import { cascadeForgetEvidenceClaim, type ForgetCascadeResult } from './forget-cascade.js';
import {
  buildEdge,
  buildHyperedge,
  buildTopic,
  deriveEdgeId,
  deriveHyperedgeId,
  deriveTopicId,
  type UpsertEdgeInput,
  type UpsertHyperedgeInput,
  type UpsertTopicInput,
} from './graph-builders.js';
import {
  derivePredictionId,
  queryPredictions,
  resolvePredictionOutcome,
  upsertPrediction,
  type ResolvePredictionResult,
  type UpsertPredictionInput,
  type UpsertPredictionResult,
} from './prediction-writer.js';

export {
  cascadeForgetEvidenceClaim,
  deriveEdgeId,
  deriveHyperedgeId,
  derivePredictionId,
  deriveTopicId,
  queryPredictions,
  resolvePredictionOutcome,
  upsertPrediction,
  type ForgetCascadeResult,
  type ResolvePredictionResult,
  type UpsertEdgeInput,
  type UpsertHyperedgeInput,
  type UpsertPredictionInput,
  type UpsertPredictionResult,
  type UpsertTopicInput,
};

const log = createLogger({ module: 'ontology-graph-writer' });

export type GraphWriteRefusal =
  'disabled' | 'not_member' | 'erased' | 'invalid' | 'not_found' | 'forgotten';

export type UpsertEdgeResult =
  | { readonly ok: true; readonly op: 'created' | 'updated'; readonly edge: OntologyEdge }
  | { readonly ok: false; readonly reason: GraphWriteRefusal };

export type UpsertHyperedgeResult =
  | { readonly ok: true; readonly op: 'created' | 'updated'; readonly hyperedge: OntologyHyperedge }
  | { readonly ok: false; readonly reason: GraphWriteRefusal };

export type UpsertTopicResult =
  | { readonly ok: true; readonly op: 'created' | 'updated'; readonly topic: OntologyTopic }
  | { readonly ok: false; readonly reason: GraphWriteRefusal };

export async function upsertEdge(
  store: OntologyGraphStore,
  userId: string,
  input: UpsertEdgeInput,
  env: Env = process.env
): Promise<UpsertEdgeResult> {
  if (!ontologyCoreEnabled(env)) return { ok: false, reason: 'disabled' };
  if (!isValidMemberUserId(userId)) return { ok: false, reason: 'not_member' };
  const id =
    input.id ??
    deriveEdgeId(input.sourceId, input.predicate, input.targetId, input.qualifier ?? null);

  return store.runTransaction(async (tx): Promise<UpsertEdgeResult> => {
    if (await tx.isAccountErased(userId)) return { ok: false, reason: 'erased' };
    const existing = await tx.getEdgeById(userId, id);
    if (existing && existing.forgottenAt !== null) return { ok: false, reason: 'forgotten' };
    const built = buildEdge(userId, id, input, existing);
    if (!built) return { ok: false, reason: 'invalid' };
    tx.saveEdge(userId, built);
    const op = existing ? 'updated' : 'created';
    log.info(
      {
        uid: userId,
        edgeId: built.id,
        op,
        predicate: built.predicate,
        viewCount: built.views.length,
      },
      'Ontology edge persisted'
    );
    return { ok: true, op, edge: built };
  });
}

export async function queryEdges(
  store: OntologyGraphStore,
  userId: string,
  opts: ListEdgesOptions = {},
  env: Env = process.env
): Promise<OntologyEdge[]> {
  if (!ontologyCoreEnabled(env) || !isValidMemberUserId(userId)) return [];
  return store.listEdges(userId, opts);
}

export async function upsertHyperedge(
  store: OntologyGraphStore,
  userId: string,
  input: UpsertHyperedgeInput,
  env: Env = process.env
): Promise<UpsertHyperedgeResult> {
  if (!ontologyCoreEnabled(env)) return { ok: false, reason: 'disabled' };
  if (!isValidMemberUserId(userId)) return { ok: false, reason: 'not_member' };
  const anchor = input.temporal.eventDate ?? input.temporal.recordedAt;
  const id = input.id ?? deriveHyperedgeId(input.eventConceptId, input.trigger, anchor);

  return store.runTransaction(async (tx): Promise<UpsertHyperedgeResult> => {
    if (await tx.isAccountErased(userId)) return { ok: false, reason: 'erased' };
    const existing = await tx.getHyperedgeById(userId, id);
    if (existing && existing.forgottenAt !== null) return { ok: false, reason: 'forgotten' };
    const built = buildHyperedge(userId, id, input, existing);
    if (!built) return { ok: false, reason: 'invalid' };
    tx.saveHyperedge(userId, built);
    const op = existing ? 'updated' : 'created';
    log.info(
      {
        uid: userId,
        hyperedgeId: built.id,
        op,
        lifecycle: built.lifecycle,
        roleCount: built.roles.length,
        hasCueTrigger: built.cueTrigger !== undefined,
      },
      'Ontology hyperedge persisted'
    );
    return { ok: true, op, hyperedge: built };
  });
}

export async function queryHyperedges(
  store: OntologyGraphStore,
  userId: string,
  opts: ListHyperedgesOptions = {},
  env: Env = process.env
): Promise<OntologyHyperedge[]> {
  if (!ontologyCoreEnabled(env) || !isValidMemberUserId(userId)) return [];
  return store.listHyperedges(userId, opts);
}

export async function upsertTopic(
  store: OntologyGraphStore,
  userId: string,
  input: UpsertTopicInput,
  env: Env = process.env
): Promise<UpsertTopicResult> {
  if (!ontologyCoreEnabled(env)) return { ok: false, reason: 'disabled' };
  if (!isValidMemberUserId(userId)) return { ok: false, reason: 'not_member' };
  const slug = normalizeTopicSlug(input.slug);
  if (!slug) return { ok: false, reason: 'invalid' };
  const id = input.id ?? deriveTopicId(input.domain, slug);
  const nowIso = (input.at ?? new Date()).toISOString();

  return store.runTransaction(async (tx): Promise<UpsertTopicResult> => {
    if (await tx.isAccountErased(userId)) return { ok: false, reason: 'erased' };
    const existing = (await tx.getTopicById(userId, id)) ?? (await tx.getTopicBySlug(userId, slug));
    if (existing && existing.forgottenAt !== null) return { ok: false, reason: 'forgotten' };
    const built = buildTopic(userId, existing?.id ?? id, { ...input, slug }, existing, nowIso);
    if (!built) return { ok: false, reason: 'invalid' };
    tx.saveTopic(userId, built);
    const op = existing ? 'updated' : 'created';
    log.info(
      {
        uid: userId,
        topicId: built.id,
        op,
        domain: built.domain,
        avoided: built.callerAvoidance.avoided,
      },
      'Ontology topic persisted'
    );
    return { ok: true, op, topic: built };
  });
}

export async function queryTopics(
  store: OntologyGraphStore,
  userId: string,
  opts: ListTopicsOptions = {},
  env: Env = process.env
): Promise<OntologyTopic[]> {
  if (!ontologyCoreEnabled(env) || !isValidMemberUserId(userId)) return [];
  return store.listTopics(userId, opts);
}
