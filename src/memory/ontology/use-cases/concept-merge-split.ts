/**
 * Non-destructive O(1) redirect merge (`mergedIntoConceptId`) and split
 * (`splitIntoConceptIds`) operations preserving 100% readability of historical claims.
 *
 * Pure use-case module: zero Firestore imports.
 * Logs ONLY opaque IDs, counts, and enum reasons (zero PII).
 *
 * @module memory/ontology/use-cases/concept-merge-split
 */

import { createLogger } from '../../../utils/safe-logger.js';
import {
  validateConceptDag,
  type ConceptRelation,
  type OntologyConcept,
  type SlotSchema,
} from '../domain/concept.js';
import { indexConceptsById, resolveConceptRedirect } from '../domain/concept-lattice.js';
import { ONTOLOGY_SCHEMA_VERSION, type ConceptId } from '../domain/primitives.js';
import type { OntologyConceptStore } from '../ports/concept-store.js';
import { containsCallerPii, sanitizeGlobalConceptLabel } from './concept-clustering.js';
import {
  deriveConceptId,
  ontologyConceptEvolutionEnabled,
  type MergeConceptsResult,
  type PromotionOptions,
  type SplitChildSpec,
  type SplitConceptResult,
} from './concept-evolution-types.js';

const log = createLogger({ module: 'ontology-concept-merge-split' });

function mergeRelations(
  winnerId: ConceptId,
  winnerRels: readonly ConceptRelation[],
  loserRels: readonly ConceptRelation[]
): ConceptRelation[] {
  const seen = new Set<string>();
  const out: ConceptRelation[] = [];
  for (const rel of [...winnerRels, ...loserRels]) {
    if (rel.targetConceptId === winnerId) continue;
    const key = `${rel.kind}:${rel.targetConceptId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(rel);
  }
  return out;
}

function mergeSlots(
  winnerSlots: readonly SlotSchema[],
  loserSlots: readonly SlotSchema[]
): SlotSchema[] {
  const seen = new Set(winnerSlots.map((s) => s.name));
  return [...winnerSlots, ...loserSlots.filter((s) => !seen.has(s.name))];
}

function isSplitConcept(concept: OntologyConcept): boolean {
  return concept.lifecycle === 'split' || concept.splitIntoConceptIds.length > 0;
}

function resolveMergeWinner(
  byId: ReadonlyMap<ConceptId, OntologyConcept>,
  loser: OntologyConcept,
  winner: OntologyConcept
):
  | { readonly ok: true; readonly winner: OntologyConcept }
  | {
      readonly ok: false;
      readonly reason:
        'cannot_merge_split' | 'redirect_cycle' | 'max_hops_exceeded' | 'not_found' | 'dag_cycle';
    } {
  if (isSplitConcept(loser) || isSplitConcept(winner)) {
    log.warn(
      { loserId: loser.id, winnerId: winner.id, reason: 'cannot_merge_split' },
      'Refused concept merge involving a split concept'
    );
    return { ok: false, reason: 'cannot_merge_split' };
  }
  const resolved = resolveConceptRedirect(byId, winner.id);
  let finalWinnerId: ConceptId;
  switch (resolved.status) {
    case 'active':
      finalWinnerId = resolved.conceptId;
      break;
    case 'merged':
      finalWinnerId = resolved.canonicalConceptId;
      break;
    case 'split':
      log.warn(
        { loserId: loser.id, winnerId: winner.id, reason: 'cannot_merge_split' },
        'Refused concept merge whose target resolves to a split concept'
      );
      return { ok: false, reason: 'cannot_merge_split' };
    case 'cycle_detected':
      log.warn(
        { loserId: loser.id, winnerId: winner.id, reason: 'redirect_cycle' },
        'Refused concept merge into cyclic redirect target'
      );
      return { ok: false, reason: 'redirect_cycle' };
    case 'max_hops_exceeded':
      log.warn(
        { loserId: loser.id, winnerId: winner.id, reason: 'max_hops_exceeded' },
        'Refused concept merge exceeding redirect hop limit'
      );
      return { ok: false, reason: 'max_hops_exceeded' };
    case 'not_found':
      return { ok: false, reason: 'not_found' };
  }
  if (finalWinnerId === loser.id) return { ok: false, reason: 'dag_cycle' };
  const finalWinner = byId.get(finalWinnerId);
  if (!finalWinner) return { ok: false, reason: 'not_found' };
  if (isSplitConcept(finalWinner)) return { ok: false, reason: 'cannot_merge_split' };
  return { ok: true, winner: finalWinner };
}

/**
 * Non-destructive O(1) redirect merge: sets `mergedIntoConceptId` on `loser`,
 * path-compresses any prior redirects pointing at `loser` directly to `finalWinner`,
 * and fails closed if merged relations would create a DAG cycle or target a split/cyclic node.
 */
export async function mergeConcepts(
  store: OntologyConceptStore,
  concepts: readonly OntologyConcept[],
  loserId: ConceptId,
  winnerId: ConceptId,
  opts: PromotionOptions = {}
): Promise<MergeConceptsResult> {
  if (!ontologyConceptEvolutionEnabled(opts.env)) return { ok: false, reason: 'disabled' };
  if (loserId === winnerId) return { ok: false, reason: 'same_concept' };

  const byId = indexConceptsById(concepts);
  const loser = byId.get(loserId);
  const winner = byId.get(winnerId);
  if (!loser || !winner) return { ok: false, reason: 'not_found' };
  if (loser.scope === 'core_seed') return { ok: false, reason: 'cannot_merge_core_seed' };

  const target = resolveMergeWinner(byId, loser, winner);
  if (!target.ok) return target;
  const finalWinner = target.winner;

  const nowIso = (opts.at ?? new Date()).toISOString();
  const nextWinner: OntologyConcept = {
    ...finalWinner,
    relations: mergeRelations(finalWinner.id, finalWinner.relations, loser.relations),
    slots: mergeSlots(finalWinner.slots, loser.slots),
    stats: {
      ...finalWinner.stats,
      instanceCount: finalWinner.stats.instanceCount + loser.stats.instanceCount,
      distinctCallers: Math.max(finalWinner.stats.distinctCallers, loser.stats.distinctCallers),
      lastObservedAt:
        finalWinner.stats.lastObservedAt >= loser.stats.lastObservedAt
          ? finalWinner.stats.lastObservedAt
          : loser.stats.lastObservedAt,
    },
    updatedAt: nowIso,
  };
  const nextLoser: OntologyConcept = {
    ...loser,
    lifecycle: 'merged',
    mergedIntoConceptId: finalWinner.id,
    updatedAt: nowIso,
  };
  const repointed: OntologyConcept[] = concepts
    .filter((c) => c.mergedIntoConceptId === loser.id)
    .map((c) => ({ ...c, mergedIntoConceptId: finalWinner.id, updatedAt: nowIso }));

  const updatedMap = new Map(byId);
  for (const c of [nextWinner, nextLoser, ...repointed]) updatedMap.set(c.id, c);
  if (!validateConceptDag([...updatedMap.values()]).valid) {
    log.warn(
      { loserId: loser.id, winnerId: finalWinner.id, reason: 'dag_cycle' },
      'Refused concept merge that would introduce a DAG cycle'
    );
    return { ok: false, reason: 'dag_cycle' };
  }

  await store.runBatch((batch) => {
    for (const c of [nextWinner, nextLoser, ...repointed]) {
      if (c.scope === 'user_custom' && c.ownerUserId) batch.saveUser(c.ownerUserId, c);
      else if (c.scope === 'global_mkb') batch.saveGlobal(c);
    }
  });

  const repointedIds = repointed.map((c) => c.id);
  log.info(
    { loserId: loser.id, winnerId: finalWinner.id, repointedCount: repointedIds.length },
    'Merged ontology concepts with O(1) redirect'
  );
  return { ok: true, winner: nextWinner, loser: nextLoser, repointedIds };
}

/**
 * Non-destructive O(1) concept split: spawns >= 2 child `is_a` sub-concepts while
 * keeping the parent intact and readable via `splitIntoConceptIds`.
 */
export async function splitConcept(
  store: OntologyConceptStore,
  concepts: readonly OntologyConcept[],
  parentId: ConceptId,
  childrenSpecs: readonly SplitChildSpec[],
  opts: PromotionOptions = {}
): Promise<SplitConceptResult> {
  if (!ontologyConceptEvolutionEnabled(opts.env)) return { ok: false, reason: 'disabled' };
  if (childrenSpecs.length < 2) return { ok: false, reason: 'invalid_split' };

  const byId = indexConceptsById(concepts);
  const parent = byId.get(parentId);
  if (!parent) return { ok: false, reason: 'not_found' };
  const blocked = opts.blockedPiiTerms ?? [];
  const nowIso = (opts.at ?? new Date()).toISOString();
  const childScope = parent.scope === 'user_custom' ? 'user_custom' : 'global_mkb';

  const children: OntologyConcept[] = [];
  for (const spec of childrenSpecs) {
    const cleanSlug = sanitizeGlobalConceptLabel(spec.slug, blocked);
    if (
      !cleanSlug ||
      (childScope === 'global_mkb' &&
        (containsCallerPii(spec.displayName, blocked) ||
          containsCallerPii(spec.description, blocked)))
    ) {
      return { ok: false, reason: 'pii_detected' };
    }
    const childId = deriveConceptId(childScope, cleanSlug, parent.ownerUserId ?? undefined);
    if (byId.has(childId) || children.some((c) => c.id === childId)) {
      return { ok: false, reason: 'duplicate_concept' };
    }
    children.push({
      v: ONTOLOGY_SCHEMA_VERSION,
      id: childId,
      scope: childScope,
      ownerUserId: childScope === 'user_custom' ? parent.ownerUserId : null,
      schemaEpoch: parent.schemaEpoch,
      slug: cleanSlug,
      displayName: spec.displayName.trim(),
      description: spec.description.trim(),
      coreEntityType: parent.coreEntityType,
      relations: [
        { kind: 'is_a', targetConceptId: parent.id, weight: 0.95 },
        ...(spec.extraRelations ?? []),
      ],
      slots: spec.slots ?? parent.slots,
      defaultDomain: parent.defaultDomain,
      defaultSensitivity: parent.defaultSensitivity,
      prototypeEmbedding: spec.prototypeEmbedding ?? null,
      lifecycle: 'shadow',
      mergedIntoConceptId: null,
      splitIntoConceptIds: [],
      stats: { instanceCount: 0, distinctCallers: 0, semanticCoherence: 1, lastObservedAt: nowIso },
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  const nextParent: OntologyConcept = {
    ...parent,
    lifecycle: parent.scope === 'core_seed' ? 'core_seed' : 'split',
    splitIntoConceptIds: [
      ...new Set([...parent.splitIntoConceptIds, ...children.map((c) => c.id)]),
    ],
    updatedAt: nowIso,
  };

  const nextAll = concepts.map((c) => (c.id === parent.id ? nextParent : c)).concat(children);
  if (!validateConceptDag(nextAll).valid) return { ok: false, reason: 'dag_cycle' };

  await store.runBatch((batch) => {
    if (nextParent.scope === 'user_custom' && nextParent.ownerUserId) {
      batch.saveUser(nextParent.ownerUserId, nextParent);
    } else if (nextParent.scope === 'global_mkb') {
      batch.saveGlobal(nextParent);
    }
    for (const child of children) {
      if (child.scope === 'user_custom' && child.ownerUserId) {
        batch.saveUser(child.ownerUserId, child);
      } else {
        batch.saveGlobal(child);
      }
    }
  });

  log.info(
    { parentId: parent.id, childCount: children.length },
    'Split ontology concept with O(1) redirect'
  );
  return { ok: true, parent: nextParent, children };
}
