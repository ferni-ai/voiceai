/**
 * Persona Content Loader Service
 *
 * Loads and caches persona behavior content from JSON files.
 * Thin facade preserving all public exports while delegating types,
 * LRU caching, and domain loaders to `./content-loader/*`.
 *
 * USAGE:
 *   const trustPhrases = await loadFerniContent('trust-phrases');
 *   const lateNight = await loadFerniContent('late-night-presence');
 *
 * @module PersonaContentLoader
 */

export type {
  INoticePower,
  SilenceResponses,
  SuperhumanInsights,
} from './content-loader/core-types.js';
export type {
  BetterThanHuman,
  EnergyMatching,
  LaughterContagion,
  Quirks,
  SecretModes,
  SpeechImperfections,
} from './content-loader/human-types.js';
export type {
  InsightBriefing,
  PredictiveIntelligence,
} from './content-loader/intelligence-types.js';

import {
  clearContentCache,
  getContentCacheStats,
  getRandomPhrase,
  getRandomPhraseClean,
  loadFerniContent,
  loadPersonaBehaviors,
  loadPersonaContent,
  pruneExpiredContent,
  stripSsml,
} from './content-loader/cache.js';

import {
  getHandoffGreeting,
  loadAffirmation,
  loadBackchannels,
  loadBetterThanHuman,
  loadBreathSounds,
  loadCatchphrases,
  loadCoachingModes,
  loadConnectionVoice,
  loadDifficultConversationsVoice,
  loadEmotionalIntelligence,
  loadEnergyMatching,
  loadGoodbyes,
  loadINoticePower,
  loadInsightBriefing,
  loadLateNightPresence,
  loadLaughterContagion,
  loadLifeTransitionsVoice,
  loadOutreachVoice,
  loadPetPeeves,
  loadPredictiveIntelligence,
  loadQuietGrowthVoice,
  loadQuirks,
  loadSecondChancesVoice,
  loadSecretModes,
  loadSensoryMoments,
  loadSilenceResponses,
  loadSpeechImperfections,
  loadSuperhumanInsights,
  loadTeamCoordination,
  loadTrustPhrases,
  loadVoiceDNA,
  loadWittyRemarks,
} from './content-loader/domain-loaders.js';

export {
  clearContentCache,
  getContentCacheStats,
  getHandoffGreeting,
  getRandomPhrase,
  loadBetterThanHuman,
  loadEnergyMatching,
  loadFerniContent,
  loadINoticePower,
  loadInsightBriefing,
  loadLaughterContagion,
  loadPersonaBehaviors,
  loadPersonaContent,
  loadPredictiveIntelligence,
  loadQuirks,
  loadSecretModes,
  loadSilenceResponses,
  loadSpeechImperfections,
  loadSuperhumanInsights,
  pruneExpiredContent,
  stripSsml,
};

export default {
  loadPersonaBehaviors,
  loadPersonaContent,
  loadFerniContent, // deprecated
  loadTrustPhrases,
  loadLateNightPresence,
  loadEmotionalIntelligence,
  loadINoticePower,
  loadSuperhumanInsights,
  loadSilenceResponses,
  // Deep human system loaders
  loadQuirks,
  loadSecretModes,
  loadBetterThanHuman,
  loadSpeechImperfections,
  loadLaughterContagion,
  loadEnergyMatching,
  // Ferni 100% wiring loaders (January 2026)
  loadBackchannels,
  loadCatchphrases,
  loadGoodbyes,
  loadPetPeeves,
  loadWittyRemarks,
  loadAffirmation,
  loadBreathSounds,
  loadCoachingModes,
  loadOutreachVoice,
  loadVoiceDNA,
  loadPredictiveIntelligence,
  loadSensoryMoments,
  loadTeamCoordination,
  // Life coaching domain loaders
  loadSecondChancesVoice,
  loadConnectionVoice,
  loadDifficultConversationsVoice,
  loadLifeTransitionsVoice,
  loadQuietGrowthVoice,
  // Handoff & cross-persona loaders
  loadInsightBriefing,
  getHandoffGreeting,
  // Helpers
  getRandomPhrase,
  getRandomPhraseClean,
  stripSsml,
  clearContentCache,
  // Cache monitoring
  getContentCacheStats,
  pruneExpiredContent,
};
