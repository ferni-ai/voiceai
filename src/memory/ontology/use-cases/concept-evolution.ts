/**
 * Weekly offline Concept Lattice consolidation orchestrator.
 * Re-exports promotion, merge, and split use-cases for callers.
 *
 * Strictly gated by `ONTOLOGY_CONCEPT_EVOLUTION` (off by default: zero reads/writes).
 * Zero Firestore imports — depends only on pure domain modules and `OntologyConceptStore`.
 * Logs ONLY opaque IDs, counts, and enum reasons (zero PII).
 *
 * @module memory/ontology/use-cases/concept-evolution
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import type { ConceptRelation, OntologyConcept } from '../domain/concept.js';
import { CORE_SEED_CONCEPTS } from '../domain/core-seed-concepts.js';
import type { ConceptId } from '../domain/primitives.js';
import type { OntologyConceptStore } from '../ports/concept-store.js';
import {
  DEFAULT_CLUSTER_COSINE_THRESHOLD,
  DEFAULT_MERGE_COSINE_THRESHOLD,
  DEFAULT_MERGE_SLOT_OVERLAP,
  clusterObservations,
  computeSlotOverlap,
  containsCallerPii,
} from './concept-clustering.js';
import { cosineSimilarity } from '../../domain/vector-similarity.js';
import {
  ontologyConceptEvolutionEnabled,
  type WeeklyConceptEvolutionInput,
  type WeeklyConceptEvolutionResult,
} from './concept-evolution-types.js';
import { mergeConcepts } from './concept-merge-split.js';
import { promoteGlobalConcept } from './concept-promotion.js';

export {
  ontologyConceptEvolutionEnabled,
  type WeeklyConceptEvolutionInput,
  type WeeklyConceptEvolutionResult,
};

const log = createLogger({ module: 'ontology-concept-evolution' });

async function runAutoMergePass(
  store: OntologyConceptStore,
  lattice: OntologyConcept[],
  opts: { readonly at?: Date; readonly env: Env }
): Promise<number> {
  let mergedCount = 0;
  const activeGlobal = lattice.filter(
    (c) =>
      c.scope === 'global_mkb' &&
      c.mergedIntoConceptId === null &&
      c.lifecycle !== 'split' &&
      c.splitIntoConceptIds.length === 0 &&
      c.prototypeEmbedding !== null
  );
  const mergedIds = new Set<ConceptId>();

  for (let i = 0; i < activeGlobal.length; i++) {
    let a = activeGlobal[i];
    if (a === undefined || mergedIds.has(a.id) || !a.prototypeEmbedding) continue;
    for (let j = i + 1; j < activeGlobal.length; j++) {
      const aEmbedding = a.prototypeEmbedding;
      if (!aEmbedding) break;
      const b = activeGlobal[j];
      if (
        b === undefined ||
        mergedIds.has(b.id) ||
        !b.prototypeEmbedding ||
        a.defaultDomain !== b.defaultDomain
      ) {
        continue;
      }
      const sim = cosineSimilarity(aEmbedding, b.prototypeEmbedding);
      const overlap = computeSlotOverlap(a.slots, b.slots);
      if (sim < DEFAULT_MERGE_COSINE_THRESHOLD || overlap < DEFAULT_MERGE_SLOT_OVERLAP) continue;
      const [winner, loser] = a.stats.instanceCount >= b.stats.instanceCount ? [a, b] : [b, a];
      const merged = await mergeConcepts(store, lattice, loser.id, winner.id, opts);
      if (!merged.ok) continue;
      mergedIds.add(loser.id);
      mergedCount += 1;
      const repointedSet = new Set(merged.repointedIds);
      for (let k = 0; k < lattice.length; k++) {
        const entry = lattice[k];
        if (entry === undefined) continue;
        if (entry.id === winner.id) lattice[k] = merged.winner;
        else if (entry.id === loser.id) lattice[k] = merged.loser;
        else if (repointedSet.has(entry.id)) {
          lattice[k] = {
            ...entry,
            mergedIntoConceptId: merged.winner.id,
            updatedAt: merged.winner.updatedAt,
          };
        }
      }
      if (loser.id === a.id) break;
      a = merged.winner;
      activeGlobal[i] = merged.winner;
    }
  }
  return mergedCount;
}

/**
 * Weekly offline Concept Lattice consolidation: clusters open-label observations,
 * promotes qualifying k-anonymous global MKB concepts (`distinctCallers >= 10`, zero PII,
 * acyclic DAG), and merges near-duplicate global concepts (`cosine >= 0.90`, slot overlap `>= 0.75`).
 */
export async function runWeeklyConceptEvolution(
  store: OntologyConceptStore,
  input: WeeklyConceptEvolutionInput,
  env: Env = process.env
): Promise<WeeklyConceptEvolutionResult> {
  if (!ontologyConceptEvolutionEnabled(env)) return { ok: false, reason: 'disabled' };

  const schemaEpoch = input.schemaEpoch ?? 1;
  const globalExisting = await store.listGlobalConcepts({
    epoch: schemaEpoch,
    includeMerged: true,
  });
  const lattice: OntologyConcept[] = [...CORE_SEED_CONCEPTS, ...globalExisting];
  const clusters = clusterObservations(
    input.observations,
    input.clusterCosineThreshold ?? DEFAULT_CLUSTER_COSINE_THRESHOLD
  );

  let promotedGlobalCount = 0;
  let rejectedKAnonymity = 0;
  let rejectedPii = 0;
  let rejectedCoherence = 0;
  let rejectedCycle = 0;
  const promotedConceptIds: ConceptId[] = [];

  for (const cluster of clusters) {
    if (
      cluster.rawMemberLabels.some((raw) => containsCallerPii(raw, input.blockedPiiTerms ?? []))
    ) {
      rejectedPii += 1;
      continue;
    }
    const relations: ConceptRelation[] = cluster.parentConceptIds.map((targetConceptId) => ({
      kind: 'is_a',
      targetConceptId,
      weight: 0.85,
    }));
    const res = await promoteGlobalConcept(
      store,
      lattice,
      {
        label: cluster.rawCanonicalLabel,
        domain: cluster.domain,
        coreEntityType: cluster.coreEntityType,
        relations,
        prototypeEmbedding: cluster.centroid,
        instanceCount: cluster.instanceCount,
        distinctCallers: cluster.distinctCallers,
        semanticCoherence: cluster.semanticCoherence,
        lastObservedAt: cluster.lastObservedAt,
        schemaEpoch,
      },
      { at: input.at, env, blockedPiiTerms: input.blockedPiiTerms }
    );
    if (res.ok) {
      lattice.push(res.concept);
      promotedGlobalCount += 1;
      promotedConceptIds.push(res.concept.id);
    } else if (res.reason === 'k_anonymity_not_met') rejectedKAnonymity += 1;
    else if (res.reason === 'pii_detected') rejectedPii += 1;
    else if (res.reason === 'coherence_too_low') rejectedCoherence += 1;
    else if (res.reason === 'dag_cycle') rejectedCycle += 1;
  }

  const mergedCount = await runAutoMergePass(store, lattice, { at: input.at, env });
  log.info(
    {
      clustersEvaluated: clusters.length,
      promotedGlobalCount,
      mergedCount,
      rejectedKAnonymity,
      rejectedPii,
      rejectedCoherence,
      rejectedCycle,
    },
    'Completed weekly concept lattice evolution'
  );

  return {
    ok: true,
    clustersEvaluated: clusters.length,
    promotedGlobalCount,
    mergedCount,
    rejectedKAnonymity,
    rejectedPii,
    rejectedCoherence,
    rejectedCycle,
    promotedConceptIds,
  };
}
