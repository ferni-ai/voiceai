/**
 * Dedicated barrel for Frontier 2027 ontology geometry & coherence primitives.
 *
 * @module memory/ontology/frontier-index
 */

export {
  evaluateSheafCoherence,
  type DomainStalk,
  type SheafConstraintEdge,
} from './sheaf-coherence.js';

export {
  embedConceptHierarchy,
  mobiusAdd,
  poincareDistance,
  zoomHyperbolicConcepts,
  type AbstractionBand,
  type ConceptHierarchyNode,
} from './hyperbolic-lattice.js';
