/**
 * Public barrel for Frontier 2027 Personal Structural Causal Model & Counterfactuals.
 *
 * @module services/personal-scm
 */

export {
  fitPersonalSCM,
  identifyTopDrivers,
  simulateCounterfactual,
  type CausalGraphSpec,
  type DailyObservation,
} from './scm-engine.js';
