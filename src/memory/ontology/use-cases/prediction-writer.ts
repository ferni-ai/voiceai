/**
 * Flag-gated use cases and pure builders for `OntologyPrediction` lifecycle:
 * upsert, outcome resolution with Brier calibration, query by kind/status/entity,
 * and forget-marking helper.
 *
 * Strictly gated by `ONTOLOGY_CORE` (off -> zero reads/writes). Zero Firestore imports.
 * Zero-PII structured logs only.
 *
 * @module memory/ontology/use-cases/prediction-writer
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import {
  ONTOLOGY_SCHEMA_VERSION,
  asPredictionId,
  type BeliefPosterior,
  type ClaimId,
  type EdgeId,
  type EntityId,
  type HyperedgeId,
  type OntologyDomain,
  type PredictionId,
  type SensitivityTier,
} from '../domain/primitives.js';
import {
  computeBrierError,
  toOntologyPrediction,
  type OntologyPrediction,
  type PredictionHorizon,
  type PredictionKind,
  type PredictionOutcome,
  type PredictionStatus,
  type PredictionTimeWindow,
  type RecommendedIntervention,
} from '../domain/prediction.js';
import type { ListPredictionsOptions, OntologyPredictionStore } from '../ports/graph-store.js';
import { isValidMemberUserId, ontologyCoreEnabled } from './entity-redirect.js';
import { dedupeIds, shortOntologyHash } from './graph-builders.js';

const log = createLogger({ module: 'ontology-prediction-writer' });

export type PredictionWriteRefusal =
  'disabled' | 'not_member' | 'erased' | 'invalid' | 'not_found' | 'forgotten';

export interface UpsertPredictionInput {
  readonly id?: PredictionId;
  readonly kind: PredictionKind;
  readonly horizon: PredictionHorizon;
  readonly summary: string;
  readonly rationale: string;
  readonly targetEntityIds: readonly EntityId[];
  readonly targetHyperedgeIds?: readonly HyperedgeId[];
  readonly evidenceClaimIds: readonly ClaimId[];
  readonly causalEdgeIds?: readonly EdgeId[];
  readonly dreamRunId?: string | null;
  readonly confidence: number;
  readonly belief: BeliefPosterior;
  readonly targetWindow: PredictionTimeWindow;
  readonly intervention: RecommendedIntervention;
  readonly status?: PredictionStatus;
  readonly outcome?: PredictionOutcome | null;
  readonly domain: OntologyDomain;
  readonly sensitivity?: SensitivityTier;
  readonly at?: Date;
}

export type UpsertPredictionResult =
  | {
      readonly ok: true;
      readonly op: 'created' | 'updated';
      readonly prediction: OntologyPrediction;
    }
  | { readonly ok: false; readonly reason: PredictionWriteRefusal };

export type ResolvePredictionResult =
  | { readonly ok: true; readonly prediction: OntologyPrediction }
  | { readonly ok: false; readonly reason: PredictionWriteRefusal };

export function derivePredictionId(
  kind: PredictionKind,
  domain: OntologyDomain,
  targetStartIso: string,
  discriminator: string
): PredictionId {
  return asPredictionId(
    `prd_${shortOntologyHash(`${kind}|${domain}|${targetStartIso}|${discriminator}`)}`
  );
}

function buildPrediction(
  userId: string,
  id: PredictionId,
  input: UpsertPredictionInput,
  existing: OntologyPrediction | null,
  nowIso: string
): OntologyPrediction | null {
  const status: PredictionStatus = input.status ?? existing?.status ?? 'active';
  const outcome = input.outcome !== undefined ? input.outcome : (existing?.outcome ?? null);
  return toOntologyPrediction(id, {
    v: ONTOLOGY_SCHEMA_VERSION,
    userId,
    kind: input.kind,
    horizon: input.horizon,
    summary: input.summary,
    rationale: input.rationale,
    targetEntityIds: dedupeIds([...(existing?.targetEntityIds ?? []), ...input.targetEntityIds]),
    targetHyperedgeIds: dedupeIds([
      ...(existing?.targetHyperedgeIds ?? []),
      ...(input.targetHyperedgeIds ?? []),
    ]),
    evidenceClaimIds: dedupeIds([...(existing?.evidenceClaimIds ?? []), ...input.evidenceClaimIds]),
    causalEdgeIds: dedupeIds([...(existing?.causalEdgeIds ?? []), ...(input.causalEdgeIds ?? [])]),
    dreamRunId: input.dreamRunId !== undefined ? input.dreamRunId : (existing?.dreamRunId ?? null),
    confidence: input.confidence,
    belief: input.belief,
    targetWindow: input.targetWindow,
    intervention: input.intervention,
    status,
    outcome,
    domain: input.domain,
    sensitivity: input.sensitivity ?? existing?.sensitivity ?? 'ordinary',
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
    forgottenAt: null,
  });
}

export function markPredictionForgotten(
  prediction: OntologyPrediction,
  nowIso: string
): OntologyPrediction | null {
  const { id, ...rest } = prediction;
  return toOntologyPrediction(id, { ...rest, updatedAt: nowIso, forgottenAt: nowIso });
}

export async function upsertPrediction(
  store: OntologyPredictionStore,
  userId: string,
  input: UpsertPredictionInput,
  env: Env = process.env
): Promise<UpsertPredictionResult> {
  if (!ontologyCoreEnabled(env)) return { ok: false, reason: 'disabled' };
  if (!isValidMemberUserId(userId)) return { ok: false, reason: 'not_member' };
  const id =
    input.id ??
    derivePredictionId(
      input.kind,
      input.domain,
      input.targetWindow.startAt,
      `${input.targetEntityIds.join(',')}|${input.summary.slice(0, 64)}`
    );
  const nowIso = (input.at ?? new Date()).toISOString();

  return store.runTransaction(async (tx): Promise<UpsertPredictionResult> => {
    if (await tx.isAccountErased(userId)) return { ok: false, reason: 'erased' };
    const existing = await tx.getById(userId, id);
    if (existing && existing.forgottenAt !== null) return { ok: false, reason: 'forgotten' };
    const built = buildPrediction(userId, id, input, existing, nowIso);
    if (!built) return { ok: false, reason: 'invalid' };
    tx.save(userId, built);
    const op = existing ? 'updated' : 'created';
    log.info(
      {
        uid: userId,
        predictionId: built.id,
        op,
        kind: built.kind,
        horizon: built.horizon,
        status: built.status,
      },
      'Ontology prediction persisted'
    );
    return { ok: true, op, prediction: built };
  });
}

export async function resolvePredictionOutcome(
  store: OntologyPredictionStore,
  userId: string,
  predictionId: PredictionId,
  outcome: PredictionOutcome,
  opts: { readonly at?: Date; readonly env?: Env } = {}
): Promise<ResolvePredictionResult> {
  const env = opts.env ?? process.env;
  if (!ontologyCoreEnabled(env)) return { ok: false, reason: 'disabled' };
  if (!isValidMemberUserId(userId)) return { ok: false, reason: 'not_member' };
  const nowIso = (opts.at ?? new Date()).toISOString();

  return store.runTransaction(async (tx): Promise<ResolvePredictionResult> => {
    if (await tx.isAccountErased(userId)) return { ok: false, reason: 'erased' };
    const existing = await tx.getById(userId, predictionId);
    if (!existing) return { ok: false, reason: 'not_found' };
    if (existing.forgottenAt !== null) return { ok: false, reason: 'forgotten' };
    const brierError =
      outcome.brierError !== null
        ? outcome.brierError
        : outcome.realizedScore !== null
          ? computeBrierError(existing.confidence, outcome.realizedScore)
          : null;
    const { id, ...rest } = existing;
    const updated = toOntologyPrediction(id, {
      ...rest,
      status: outcome.outcome,
      outcome: { ...outcome, brierError },
      updatedAt: nowIso,
    });
    if (!updated) return { ok: false, reason: 'invalid' };
    tx.save(userId, updated);
    log.info(
      { uid: userId, predictionId: updated.id, outcome: outcome.outcome },
      'Ontology prediction resolved'
    );
    return { ok: true, prediction: updated };
  });
}

export async function queryPredictions(
  store: OntologyPredictionStore,
  userId: string,
  opts: ListPredictionsOptions = {},
  env: Env = process.env
): Promise<OntologyPrediction[]> {
  if (!ontologyCoreEnabled(env) || !isValidMemberUserId(userId)) return [];
  return store.listByUser(userId, opts);
}
