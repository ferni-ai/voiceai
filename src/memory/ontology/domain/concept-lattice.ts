/**
 * Polyhierarchical lattice traversal and O(1) merge/split redirect resolution
 * for `OntologyConcept` graphs.
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/concept-lattice
 */

import {
  HIERARCHICAL_RELATION_KINDS,
  type ConceptRedirectResolution,
  type ConceptRelationKind,
  type OntologyConcept,
} from './concept.js';
import type { ConceptId } from './primitives.js';

const MAX_CONCEPT_REDIRECT_HOPS = 16;

/** Builds an ID lookup map for O(1) lattice traversal and redirect resolution. */
export function indexConceptsById(
  concepts: readonly OntologyConcept[]
): ReadonlyMap<ConceptId, OntologyConcept> {
  const map = new Map<ConceptId, OntologyConcept>();
  for (const concept of concepts) map.set(concept.id, concept);
  return map;
}

/** Collects transitive ancestors along specified relation kinds (default: `is_a`, `part_of`). */
export function getConceptAncestors(
  conceptsById: ReadonlyMap<ConceptId, OntologyConcept>,
  conceptId: ConceptId,
  kinds: readonly ConceptRelationKind[] = HIERARCHICAL_RELATION_KINDS
): ConceptId[] {
  const kindSet = new Set<ConceptRelationKind>(kinds);
  const visited = new Set<ConceptId>([conceptId]);
  const ancestors: ConceptId[] = [];
  const queue: ConceptId[] = [conceptId];

  let head = 0;
  while (head < queue.length) {
    const currentId = queue[head++];
    if (currentId === undefined) continue;
    const node = conceptsById.get(currentId);
    if (!node) continue;
    for (const rel of node.relations) {
      if (!kindSet.has(rel.kind) || visited.has(rel.targetConceptId)) continue;
      visited.add(rel.targetConceptId);
      ancestors.push(rel.targetConceptId);
      queue.push(rel.targetConceptId);
    }
  }
  return ancestors;
}

/** Collects transitive descendants whose relations point to `conceptId` (default: `is_a`, `part_of`). */
export function getConceptDescendants(
  conceptsById: ReadonlyMap<ConceptId, OntologyConcept>,
  conceptId: ConceptId,
  kinds: readonly ConceptRelationKind[] = HIERARCHICAL_RELATION_KINDS
): ConceptId[] {
  const kindSet = new Set<ConceptRelationKind>(kinds);
  const reverse = new Map<ConceptId, ConceptId[]>();
  for (const node of conceptsById.values()) {
    for (const rel of node.relations) {
      if (!kindSet.has(rel.kind)) continue;
      const list = reverse.get(rel.targetConceptId);
      if (list) list.push(node.id);
      else reverse.set(rel.targetConceptId, [node.id]);
    }
  }

  const visited = new Set<ConceptId>([conceptId]);
  const descendants: ConceptId[] = [];
  const queue: ConceptId[] = [conceptId];
  let head = 0;
  while (head < queue.length) {
    const currentId = queue[head++];
    if (currentId === undefined) continue;
    for (const childId of reverse.get(currentId) ?? []) {
      if (visited.has(childId)) continue;
      visited.add(childId);
      descendants.push(childId);
      queue.push(childId);
    }
  }
  return descendants;
}

function resolveRedirectInternal(
  conceptsById: ReadonlyMap<ConceptId, OntologyConcept>,
  conceptId: ConceptId,
  maxHops: number,
  seen: ReadonlySet<ConceptId>
): ConceptRedirectResolution {
  const initial = conceptsById.get(conceptId);
  if (!initial) return { status: 'not_found' };
  if (seen.has(initial.id)) return { status: 'cycle_detected' };

  let current = initial;
  let hops = 0;
  const pathSeen = new Set<ConceptId>(seen);
  pathSeen.add(current.id);

  while (current.mergedIntoConceptId !== null) {
    const nextId = current.mergedIntoConceptId;
    if (pathSeen.has(nextId)) return { status: 'cycle_detected' };
    hops += 1;
    if (hops > maxHops) return { status: 'max_hops_exceeded' };
    const next = conceptsById.get(nextId);
    if (!next) return { status: 'not_found' };
    pathSeen.add(next.id);
    current = next;
  }

  if (current.splitIntoConceptIds.length > 0) {
    if (hops >= maxHops) return { status: 'max_hops_exceeded' };
    const remainingHops = maxHops - hops - 1;
    const activeChildren: ConceptId[] = [];
    for (const childId of current.splitIntoConceptIds) {
      if (pathSeen.has(childId)) return { status: 'cycle_detected' };
      const childRes = resolveRedirectInternal(conceptsById, childId, remainingHops, pathSeen);
      if (childRes.status === 'cycle_detected' || childRes.status === 'max_hops_exceeded') {
        return childRes;
      }
      if (
        childRes.status === 'active' ||
        childRes.status === 'merged' ||
        childRes.status === 'split'
      ) {
        activeChildren.push(...childRes.targetIds);
      } else {
        activeChildren.push(childId);
      }
    }
    const deduped = [...new Set(activeChildren)];
    return {
      status: 'split',
      originalConceptId: conceptId,
      splitConceptIds: deduped,
      targetIds: deduped,
      hops,
    };
  }

  if (hops === 0) {
    return { status: 'active', conceptId: current.id, targetIds: [current.id], hops: 0 };
  }
  return {
    status: 'merged',
    originalConceptId: conceptId,
    canonicalConceptId: current.id,
    targetIds: [current.id],
    hops,
  };
}

/**
 * Resolves a historical claim's `conceptId` through `mergedIntoConceptId` and
 * `splitIntoConceptIds` without mutating historical records. Path-compressed
 * merges resolve in 1 hop (O(1)); un-compressed chains and split graphs stay
 * bounded and cycle-safe across `merged <-> split` and `split <-> split` edges.
 */
export function resolveConceptRedirect(
  conceptsById: ReadonlyMap<ConceptId, OntologyConcept>,
  conceptId: ConceptId,
  maxHops = MAX_CONCEPT_REDIRECT_HOPS
): ConceptRedirectResolution {
  return resolveRedirectInternal(conceptsById, conceptId, maxHops, new Set<ConceptId>());
}

/** Pre-computes an O(1) redirect lookup table for every concept in a lattice snapshot. */
export function buildConceptRedirectTable(
  concepts: readonly OntologyConcept[]
): ReadonlyMap<ConceptId, ConceptRedirectResolution> {
  const byId = indexConceptsById(concepts);
  const table = new Map<ConceptId, ConceptRedirectResolution>();
  for (const concept of concepts) {
    table.set(concept.id, resolveConceptRedirect(byId, concept.id));
  }
  return table;
}
