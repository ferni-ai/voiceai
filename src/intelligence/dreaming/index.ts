/**
 * Public entrypoint for the dreaming subsystem (`src/intelligence/dreaming`).
 *
 * @module intelligence/dreaming
 */

export { MOMENT_RADAR_MIN_PROBABILITY, type MomentPrediction } from './moment-radar.js';

export {
  runNightlyDreamCycle,
  type NightlyDreamResult,
  type StyleProfileProposal,
} from './nightly-dream.js';
