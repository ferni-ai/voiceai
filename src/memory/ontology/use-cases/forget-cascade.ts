/**
 * Evidence-claim forget cascade use case: marks dependent `OntologyEdge`,
 * `OntologyHyperedge`, and `OntologyPrediction` records with `forgottenAt`.
 *
 * Strictly gated by `ONTOLOGY_CORE` (off -> zero reads/writes). Zero Firestore imports.
 * Emits zero-PII structured logs only.
 *
 * @module memory/ontology/use-cases/forget-cascade
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import {
  parseClaimId,
  type ClaimId,
  type EdgeId,
  type HyperedgeId,
  type PredictionId,
} from '../domain/primitives.js';
import type { OntologyGraphStore, OntologyPredictionStore } from '../ports/graph-store.js';
import { isValidMemberUserId, ontologyCoreEnabled } from './entity-redirect.js';
import { markEdgeForgotten, markHyperedgeForgotten } from './graph-builders.js';
import { markPredictionForgotten } from './prediction-writer.js';

const log = createLogger({ module: 'ontology-forget-cascade' });

type ForgetCascadeRefusal = 'disabled' | 'not_member' | 'erased' | 'invalid';

export type ForgetCascadeResult =
  | {
      readonly ok: true;
      readonly claimId: ClaimId;
      readonly forgottenAt: string;
      readonly forgottenEdgeIds: readonly EdgeId[];
      readonly forgottenHyperedgeIds: readonly HyperedgeId[];
      readonly forgottenPredictionIds: readonly PredictionId[];
    }
  | { readonly ok: false; readonly reason: ForgetCascadeRefusal };

/**
 * Cascades `forgottenAt` from a forgotten evidence claim to all dependent
 * `OntologyEdge`, `OntologyHyperedge`, and `OntologyPrediction` records.
 */
export async function cascadeForgetEvidenceClaim(
  stores: {
    readonly graphStore: OntologyGraphStore;
    readonly predictionStore: OntologyPredictionStore;
  },
  userId: string,
  claimId: ClaimId,
  opts: { readonly at?: Date; readonly env?: Env } = {}
): Promise<ForgetCascadeResult> {
  const env = opts.env ?? process.env;
  if (!ontologyCoreEnabled(env)) return { ok: false, reason: 'disabled' };
  if (!isValidMemberUserId(userId)) return { ok: false, reason: 'not_member' };
  if (!parseClaimId(claimId)) return { ok: false, reason: 'invalid' };
  const nowIso = (opts.at ?? new Date()).toISOString();

  const graphRes = await stores.graphStore.runTransaction(async (tx) => {
    if (await tx.isAccountErased(userId)) return { erased: true as const };
    const [edges, hyperedges] = await Promise.all([
      tx.listEdgesBySupportingClaim(userId, claimId),
      tx.listHyperedgesByEvidenceClaim(userId, claimId),
    ]);
    const forgottenEdgeIds: EdgeId[] = [];
    const forgottenHyperedgeIds: HyperedgeId[] = [];
    for (const edge of edges) {
      if (edge.forgottenAt !== null) continue;
      const marked = markEdgeForgotten(edge, nowIso);
      if (marked) {
        tx.saveEdge(userId, marked);
        forgottenEdgeIds.push(marked.id);
      }
    }
    for (const hyperedge of hyperedges) {
      if (hyperedge.forgottenAt !== null) continue;
      const marked = markHyperedgeForgotten(hyperedge, nowIso);
      if (marked) {
        tx.saveHyperedge(userId, marked);
        forgottenHyperedgeIds.push(marked.id);
      }
    }
    return { erased: false as const, forgottenEdgeIds, forgottenHyperedgeIds };
  });
  if (graphRes.erased) return { ok: false, reason: 'erased' };

  const predRes = await stores.predictionStore.runTransaction(async (tx) => {
    if (await tx.isAccountErased(userId)) return { erased: true as const };
    const predictions = await tx.listByEvidenceClaim(userId, claimId);
    const forgottenPredictionIds: PredictionId[] = [];
    for (const pred of predictions) {
      if (pred.forgottenAt !== null) continue;
      const marked = markPredictionForgotten(pred, nowIso);
      if (marked) {
        tx.save(userId, marked);
        forgottenPredictionIds.push(marked.id);
      }
    }
    return { erased: false as const, forgottenPredictionIds };
  });
  if (predRes.erased) return { ok: false, reason: 'erased' };

  log.info(
    {
      uid: userId,
      claimId,
      edgesForgotten: graphRes.forgottenEdgeIds.length,
      hyperedgesForgotten: graphRes.forgottenHyperedgeIds.length,
      predictionsForgotten: predRes.forgottenPredictionIds.length,
    },
    'Cascaded evidence claim forget across ontology graph and predictions'
  );
  return {
    ok: true,
    claimId,
    forgottenAt: nowIso,
    forgottenEdgeIds: graphRes.forgottenEdgeIds,
    forgottenHyperedgeIds: graphRes.forgottenHyperedgeIds,
    forgottenPredictionIds: predRes.forgottenPredictionIds,
  };
}
