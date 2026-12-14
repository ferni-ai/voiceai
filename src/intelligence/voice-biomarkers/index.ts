/**
 * Vocal Biomarkers Public API
 *
 * Non-blocking 5-15s sliding window biomarker sidecar and 30-day rolling
 * per-caller vocal baseline. Zero clinical diagnoses, zero raw audio persistence.
 *
 * @module intelligence/voice-biomarkers
 */

export type {
  VocalBaselinePort,
  VocalBaselineSnapshot,
  VocalBiomarkerObservation,
  VocalBiomarkerReading,
} from './types.js';

export {
  cacheVocalBaseline,
  clearCachedVocalBaseline,
  getCachedVocalBaseline,
  isVocalBaselineErased,
  ROLLING_BASELINE_WINDOW_DAYS,
} from './rolling-baseline.js';

export {
  clearUserVocalBiomarkerSidecars,
  getVocalBiomarkerSidecar,
  recordVocalBiomarkerObservation,
  removeVocalBiomarkerSidecar,
  vocalBiomarkerSidecarOn,
} from './sidecar.js';

export {
  evaluateOpeningVocalRead,
  longitudinalAcousticMemoryOn,
  type OpeningVocalRead,
  type OpeningVocalState,
} from './longitudinal-baseline.js';
