/**
 * Polyhierarchical Concept Lattice domain model and fail-closed acyclic DAG
 * validator (`is_a` / `part_of`). Re-exports types, guards, and `toOntologyConcept`.
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/concept
 */

import type { ConceptDagValidationResult, OntologyConcept } from './concept-schema.js';
import type { ConceptId } from './primitives.js';

export * from './concept-schema.js';
export { toOntologyConcept } from './concept-parser.js';

/**
 * Validates that all `is_a` and `part_of` relations form a strict acyclic DAG,
 * with no duplicate concept IDs and no self-redirects. Fails closed on any cycle.
 */
export function validateConceptDag(
  concepts: readonly OntologyConcept[]
): ConceptDagValidationResult {
  const byId = new Map<ConceptId, OntologyConcept>();
  for (const concept of concepts) {
    if (byId.has(concept.id)) {
      return { valid: false, reason: 'duplicate_id', conceptId: concept.id };
    }
    if (
      concept.mergedIntoConceptId === concept.id ||
      concept.splitIntoConceptIds.includes(concept.id)
    ) {
      return { valid: false, reason: 'self_redirect', conceptId: concept.id };
    }
    byId.set(concept.id, concept);
  }

  // 0 = unvisited, 1 = visiting (on active DFS stack), 2 = completely explored
  const state = new Map<ConceptId, 0 | 1 | 2>();
  const stack: ConceptId[] = [];

  const dfs = (id: ConceptId): readonly ConceptId[] | null => {
    state.set(id, 1);
    stack.push(id);
    const node = byId.get(id);
    if (node) {
      for (const rel of node.relations) {
        if (rel.kind !== 'is_a' && rel.kind !== 'part_of') continue;
        const target = rel.targetConceptId;
        if (target === id) return [id, id];
        const targetState = state.get(target) ?? 0;
        if (targetState === 1) {
          const idx = stack.indexOf(target);
          return [...stack.slice(idx), target];
        }
        if (targetState === 0 && byId.has(target)) {
          const cycle = dfs(target);
          if (cycle) return cycle;
        }
      }
    }
    stack.pop();
    state.set(id, 2);
    return null;
  };

  for (const concept of concepts) {
    if ((state.get(concept.id) ?? 0) === 0) {
      const cyclePath = dfs(concept.id);
      if (cyclePath) return { valid: false, reason: 'cycle', cyclePath };
    }
  }
  return { valid: true };
}
