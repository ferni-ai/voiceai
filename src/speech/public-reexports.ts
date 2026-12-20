/**
 * Public re-exports for the speech expression bounded context (`src/speech/index.ts`).
 *
 * Keeps `src/speech/index.ts` below its size baseline while exposing
 * barrel-encapsulated expression services to L4/L5 callers.
 *
 * @module speech/public-reexports
 */

export {
  quickHumanizeSync,
  loadSpeechProfile,
  clearSpeechProfileCache,
  preloadAllSpeechProfiles,
  getInjectionConfig,
  getSpeechProfileSync,
  areSpeechProfilesPreloaded,
  selectThinkingSoundSync,
  selectImperfectionSync,
  selectBreathSoundSync,
  type BehaviorSelectionContext,
  type EmotionalSelectionContext,
  type ContentSelectionContext,
  type SelectedBehavior,
  type SpeechImperfectionsSchema,
  type ThinkingSoundsSchema,
  type BackchannelsSchema,
  type BreathSoundsSchema,
  type PersonaSpeechProfile,
  type ImperfectionCategory,
  type CoreImperfectionCategory,
  type ExtendedImperfectionCategory,
  type InjectionConfig,
} from './humanization/index.js';

export { getAmbientAwarenessService } from './ambient-awareness.js';
export { getMultiSignalLaughterDetector } from './multi-signal-laughter.js';
export { getVoiceHumanizationService } from './voice-humanization.js';
export { getWordTimingRhythmService } from './word-timing-rhythm.js';
