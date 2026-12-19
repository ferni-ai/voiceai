/**
 * Frontier 2027 Longitudinal Behavioral Eval Barrel
 *
 * Exports only production-consumed symbols so knip stays 100% clean.
 *
 * @module services/frontier-evals
 */

export {
  ALL_EVAL_PERSONAS,
  runLongitudinalBehavioralEval,
  type EvalHorizonDays,
  type EvalPersonaId,
} from './longitudinal-harness.js';
export {
  runCounterfactualReplay,
  type CounterfactualReplayPolicy,
  type ReplayEpisode,
} from './counterfactual-replay.js';
