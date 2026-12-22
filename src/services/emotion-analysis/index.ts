/**
 * Public L3:affect barrel for emotion-analysis.
 *
 * Callers outside `L3:affect` import the pure domain capabilities through this index
 * instead of reaching into internal module paths.
 *
 * @module services/emotion-analysis
 */

export {
  computeAcousticAffectVector,
  type AcousticAffectVector,
} from './domain/acoustic-affect-vector.js';
