/**
 * Public barrel for Frontier 2027 Sleep-Time Consolidation & Surprise Gating.
 *
 * @module services/sleep-consolidation
 */

export {
  evaluateSurpriseGate,
  type BeliefExpectation,
  type SurpriseObservation,
} from './surprise-gate.js';

export { runSleepTimeConsolidation, type ConsolidationEpisode } from './playbook-distiller.js';
