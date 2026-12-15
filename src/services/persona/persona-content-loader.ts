/**
 * Persona Content Loader Service
 *
 * Loads and caches persona behavior content from JSON files.
 * This enables context builders and tools to access rich, persona-specific
 * content without hardcoding phrases.
 *
 * @module PersonaContentLoader
 */

import { createLogger } from '../../utils/safe-logger.js';
// NOTE: Do NOT use static import from personas/bundles here (breaks cycle at compile time).
import type { BundleBehaviors } from '../../personas/bundles/types.js';
import type {
  BetterThanHuman,
  EnergyMatching,
  LaughterContagion,
  SpeechImperfections,
} from './content-types/better-than-human-types.js';
import type {
  EmotionalIntelligence,
  INoticePower,
  LateNightPresence,
  Quirks,
  SecretModes,
  SilenceResponses,
  SuperhumanInsights,
  TrustPhrases,
} from './content-types/core-content-types.js';
import type {
  InsightBriefing,
  PredictiveIntelligence,
  SensoryMoments,
  TeamCoordination,
} from './content-types/intelligence-content-types.js';
import type { OutreachVoice, VoiceDNA } from './content-types/outreach-voice-types.js';
import type {
  Affirmation,
  Backchannels,
  BreathSounds,
  Catchphrases,
  CoachingModes,
  Goodbyes,
  PetPeeves,
  WittyRemarks,
} from './content-types/persona-voice-types.js';
import type {
  ConnectionVoice,
  DifficultConversationsVoice,
  LifeTransitionsVoice,
  QuietGrowthVoice,
  SecondChancesVoice,
} from './content-types/voice-journey-types.js';
import {
  clearContentCache,
  getCachedBehaviors,
  getCachedContent,
  getContentCacheStats,
  pruneExpiredContent,
  setCachedBehaviors,
  setCachedContent,
} from './persona-content-cache.js';

export type {
  BetterThanHuman,
  EnergyMatching,
  LaughterContagion,
  SpeechImperfections,
} from './content-types/better-than-human-types.js';
export type {
  INoticePower,
  Quirks,
  SecretModes,
  SilenceResponses,
  SuperhumanInsights,
} from './content-types/core-content-types.js';
export type {
  InsightBriefing,
  PredictiveIntelligence,
} from './content-types/intelligence-content-types.js';
export {
  clearContentCache,
  getContentCacheStats,
  pruneExpiredContent,
} from './persona-content-cache.js';

const log = createLogger({ module: 'PersonaContentLoader' });

async function loadBundleByIdDynamic(
  personaId: string
): Promise<{ getBehaviors: () => Promise<BundleBehaviors> } | null> {
  const { loadBundleById } = await import('../../personas/bundles/index.js');
  return loadBundleById(personaId);
}

// LOADER FUNCTIONS
// ============================================================================

/**
 * Load all behaviors for a persona (cached with LRU eviction)
 */
export async function loadPersonaBehaviors(personaId: string): Promise<BundleBehaviors | null> {
  const cacheKey = `behaviors:${personaId}`;

  // Check cache with LRU tracking
  const cached = getCachedBehaviors(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const bundle = await loadBundleByIdDynamic(personaId);
    if (!bundle) {
      log.warn({ personaId }, 'Persona bundle not found');
      return null;
    }

    const behaviors = await bundle.getBehaviors();

    // Store with LRU eviction
    setCachedBehaviors(cacheKey, behaviors);

    log.debug(
      { personaId, behaviorCount: Object.keys(behaviors).length },
      'Loaded persona behaviors'
    );

    return behaviors;
  } catch (error) {
    log.error({ personaId, error: String(error) }, 'Failed to load persona behaviors');
    return null;
  }
}

/**
 * Load specific behavior content for Ferni (legacy, use loadPersonaContent instead)
 * @deprecated Use loadPersonaContent(personaId, behaviorName) instead
 */
export async function loadFerniContent<T>(behaviorName: keyof BundleBehaviors): Promise<T | null> {
  return loadPersonaContent<T>('ferni', behaviorName);
}

/**
 * Load specific behavior content for ANY persona (cached with LRU eviction)
 * This is the primary way to access persona-specific 200% content
 */
export async function loadPersonaContent<T>(
  personaId: string,
  behaviorName: keyof BundleBehaviors
): Promise<T | null> {
  const cacheKey = `${personaId}:${behaviorName}`;

  // Check cache with LRU tracking
  const cached = getCachedContent<T>(cacheKey);
  if (cached !== null) {
    return cached as T;
  }

  const behaviors = await loadPersonaBehaviors(personaId);
  if (!behaviors) {
    return null;
  }

  const content = behaviors[behaviorName] as T | undefined;
  if (content) {
    // Store with LRU eviction
    setCachedContent(cacheKey, content);
  }

  return content || null;
}

/**
 * Load trust phrases for a specific persona
 * Falls back to Ferni if not available for the requested persona
 */
async function loadTrustPhrases(personaId = 'ferni'): Promise<TrustPhrases | null> {
  // Try to load for the specific persona first
  const phrases = await loadPersonaContent<TrustPhrases>(personaId, 'trust_phrases');
  if (phrases) {
    return phrases;
  }

  // Fall back to Ferni if persona doesn't have trust phrases
  if (personaId !== 'ferni') {
    log.debug({ personaId }, 'No trust phrases for persona, falling back to Ferni');
    return loadPersonaContent<TrustPhrases>('ferni', 'trust_phrases');
  }

  return null;
}

/**
 * Load late-night presence content for a specific persona
 */
async function loadLateNightPresence(personaId = 'ferni'): Promise<LateNightPresence | null> {
  const content = await loadPersonaContent<LateNightPresence>(personaId, 'late_night_presence');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<LateNightPresence>('ferni', 'late_night_presence');
  }
  return null;
}

/**
 * Load emotional intelligence patterns for a specific persona
 */
async function loadEmotionalIntelligence(
  personaId = 'ferni'
): Promise<EmotionalIntelligence | null> {
  const content = await loadPersonaContent<EmotionalIntelligence>(
    personaId,
    'emotional_intelligence'
  );
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<EmotionalIntelligence>('ferni', 'emotional_intelligence');
  }
  return null;
}

/**
 * Load I-notice power content for a specific persona
 */
export async function loadINoticePower(personaId = 'ferni'): Promise<INoticePower | null> {
  const content = await loadPersonaContent<INoticePower>(personaId, 'i_notice_power');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<INoticePower>('ferni', 'i_notice_power');
  }
  return null;
}

/**
 * Load superhuman insights content for a specific persona
 */
export async function loadSuperhumanInsights(
  personaId = 'ferni'
): Promise<SuperhumanInsights | null> {
  const content = await loadPersonaContent<SuperhumanInsights>(personaId, 'superhuman_insights');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<SuperhumanInsights>('ferni', 'superhuman_insights');
  }
  return null;
}

/**
 * Load silence responses content for a specific persona
 * Used for meaningful silence moments that feel like genuine human connection
 */
export async function loadSilenceResponses(personaId = 'ferni'): Promise<SilenceResponses | null> {
  const content = await loadPersonaContent<SilenceResponses>(personaId, 'silence_responses');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<SilenceResponses>('ferni', 'silence_responses');
  }
  return null;
}

// ============================================================================
// LIFE COACHING DOMAIN LOADERS
// ============================================================================

/**
 * Load second-chances voice content for life coaching
 */
async function loadSecondChancesVoice(personaId = 'ferni'): Promise<SecondChancesVoice | null> {
  const content = await loadPersonaContent<SecondChancesVoice>(personaId, 'second_chances_voice');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<SecondChancesVoice>('ferni', 'second_chances_voice');
  }
  return null;
}

/**
 * Load connection voice content for life coaching
 */
async function loadConnectionVoice(personaId = 'ferni'): Promise<ConnectionVoice | null> {
  const content = await loadPersonaContent<ConnectionVoice>(personaId, 'connection_voice');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<ConnectionVoice>('ferni', 'connection_voice');
  }
  return null;
}

/**
 * Load difficult-conversations voice content for life coaching
 */
async function loadDifficultConversationsVoice(
  personaId = 'ferni'
): Promise<DifficultConversationsVoice | null> {
  const content = await loadPersonaContent<DifficultConversationsVoice>(
    personaId,
    'difficult_conversations_voice'
  );
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<DifficultConversationsVoice>(
      'ferni',
      'difficult_conversations_voice'
    );
  }
  return null;
}

/**
 * Load life-transitions voice content for life coaching
 */
async function loadLifeTransitionsVoice(personaId = 'ferni'): Promise<LifeTransitionsVoice | null> {
  const content = await loadPersonaContent<LifeTransitionsVoice>(
    personaId,
    'life_transitions_voice'
  );
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<LifeTransitionsVoice>('ferni', 'life_transitions_voice');
  }
  return null;
}

/**
 * Load quiet-growth voice content for life coaching
 */
async function loadQuietGrowthVoice(personaId = 'ferni'): Promise<QuietGrowthVoice | null> {
  const content = await loadPersonaContent<QuietGrowthVoice>(personaId, 'quiet_growth_voice');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<QuietGrowthVoice>('ferni', 'quiet_growth_voice');
  }
  return null;
}

// ============================================================================
// HANDOFF & CROSS-PERSONA LOADERS
// ============================================================================

/**
 * Load insight briefing content for a specific persona.
 * Used during handoffs to provide rich cross-team context and
 * domain-specific greeting templates.
 */
export async function loadInsightBriefing(personaId = 'ferni'): Promise<InsightBriefing | null> {
  const content = await loadPersonaContent<InsightBriefing>(personaId, 'insight_briefing');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<InsightBriefing>('ferni', 'insight_briefing');
  }
  return null;
}

/**
 * Get a handoff greeting for a persona receiving from another persona.
 * Returns a random greeting template or null if none available.
 */
export async function getHandoffGreeting(
  receivingPersonaId: string,
  fromPersonaId: string
): Promise<string | null> {
  const briefing = await loadInsightBriefing(receivingPersonaId);
  if (!briefing?.handoff_greetings) return null;

  // Map persona ID to greeting key
  const greetingKey =
    `from_${fromPersonaId.replace(/-/g, '_')}` as keyof typeof briefing.handoff_greetings;
  const greetings = briefing.handoff_greetings[greetingKey] ?? briefing.handoff_greetings.generic;

  return getRandomPhrase(greetings);
}

// ============================================================================
// DEEP HUMAN SYSTEM LOADERS
// ============================================================================

/**
 * Load quirks content for a specific persona
 * Used for personality traits, habits, guilty pleasures that make them human
 */
export async function loadQuirks(personaId = 'ferni'): Promise<Quirks | null> {
  const content = await loadPersonaContent<Quirks>(personaId, 'quirks');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<Quirks>('ferni', 'quirks');
  }
  return null;
}

/**
 * Load secret modes content for a specific persona
 * Used for contextual personality shifts (mentor depth, late night, etc.)
 */
export async function loadSecretModes(personaId = 'ferni'): Promise<SecretModes | null> {
  const content = await loadPersonaContent<SecretModes>(personaId, 'secret_modes');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<SecretModes>('ferni', 'secret_modes');
  }
  return null;
}

/**
 * Load better-than-human content for a specific persona
 * Used for superhuman bonding capabilities
 */
export async function loadBetterThanHuman(personaId = 'ferni'): Promise<BetterThanHuman | null> {
  const content = await loadPersonaContent<BetterThanHuman>(personaId, 'better_than_human');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<BetterThanHuman>('ferni', 'better_than_human');
  }
  return null;
}

/**
 * Load speech imperfections content for a specific persona
 * Used for natural speech patterns that make conversation feel real
 */
export async function loadSpeechImperfections(
  personaId = 'ferni'
): Promise<SpeechImperfections | null> {
  const content = await loadPersonaContent<SpeechImperfections>(personaId, 'speech_imperfections');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<SpeechImperfections>('ferni', 'speech_imperfections');
  }
  return null;
}

/**
 * Load laughter contagion content for a specific persona
 * Used for natural laughter joining
 */
export async function loadLaughterContagion(
  personaId = 'ferni'
): Promise<LaughterContagion | null> {
  const content = await loadPersonaContent<LaughterContagion>(personaId, 'laughter_contagion');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<LaughterContagion>('ferni', 'laughter_contagion');
  }
  return null;
}

/**
 * Load energy matching content for a specific persona
 * Used for mirroring user energy levels
 */
export async function loadEnergyMatching(personaId = 'ferni'): Promise<EnergyMatching | null> {
  const content = await loadPersonaContent<EnergyMatching>(personaId, 'energy_matching');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<EnergyMatching>('ferni', 'energy_matching');
  }
  return null;
}

// ============================================================================
// FERNI 100% WIRING - New loader functions (January 2026)
// ============================================================================

/**
 * Load backchannels content for a specific persona
 * Used for natural listening sounds ("mm-hmm", "yeah")
 */
async function loadBackchannels(personaId = 'ferni'): Promise<Backchannels | null> {
  const content = await loadPersonaContent<Backchannels>(personaId, 'backchannels');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<Backchannels>('ferni', 'backchannels');
  }
  return null;
}

/**
 * Load catchphrases content for a specific persona
 * Used for signature phrases (rare, earned moments)
 */
async function loadCatchphrases(personaId = 'ferni'): Promise<Catchphrases | null> {
  const content = await loadPersonaContent<Catchphrases>(personaId, 'catchphrases');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<Catchphrases>('ferni', 'catchphrases');
  }
  return null;
}

/**
 * Load goodbyes content for a specific persona
 * Used for warm session endings
 */
async function loadGoodbyes(personaId = 'ferni'): Promise<Goodbyes | null> {
  const content = await loadPersonaContent<Goodbyes>(personaId, 'goodbyes');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<Goodbyes>('ferni', 'goodbyes');
  }
  return null;
}

/**
 * Load pet peeves content for a specific persona
 * Used for authentic personality triggers
 */
async function loadPetPeeves(personaId = 'ferni'): Promise<PetPeeves | null> {
  const content = await loadPersonaContent<PetPeeves>(personaId, 'pet_peeves');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<PetPeeves>('ferni', 'pet_peeves');
  }
  return null;
}

/**
 * Load witty remarks content for a specific persona
 * Used for humor and self-deprecation
 */
async function loadWittyRemarks(personaId = 'ferni'): Promise<WittyRemarks | null> {
  const content = await loadPersonaContent<WittyRemarks>(personaId, 'witty_remarks');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<WittyRemarks>('ferni', 'witty_remarks');
  }
  return null;
}

/**
 * Load affirmation content for a specific persona
 * Used for earned encouragement and celebration
 */
async function loadAffirmation(personaId = 'ferni'): Promise<Affirmation | null> {
  const content = await loadPersonaContent<Affirmation>(personaId, 'affirmation');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<Affirmation>('ferni', 'affirmation');
  }
  return null;
}

/**
 * Load breath sounds content for a specific persona
 * Used for grounding presence and Wyoming stillness
 */
async function loadBreathSounds(personaId = 'ferni'): Promise<BreathSounds | null> {
  const content = await loadPersonaContent<BreathSounds>(personaId, 'breath_sounds');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<BreathSounds>('ferni', 'breath_sounds');
  }
  return null;
}

/**
 * Load coaching modes content for a specific persona
 * Used for adaptive coaching style transitions
 */
async function loadCoachingModes(personaId = 'ferni'): Promise<CoachingModes | null> {
  const content = await loadPersonaContent<CoachingModes>(personaId, 'coaching_modes');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<CoachingModes>('ferni', 'coaching_modes');
  }
  return null;
}

/**
 * Load outreach voice content for a specific persona
 * Used for proactive messaging voice profile
 */
async function loadOutreachVoice(personaId = 'ferni'): Promise<OutreachVoice | null> {
  const content = await loadPersonaContent<OutreachVoice>(personaId, 'outreach_voice');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<OutreachVoice>('ferni', 'outreach_voice');
  }
  return null;
}

/**
 * Load voice DNA content for a specific persona
 * Used for core character essence (WHO Ferni is, not WHAT he says)
 */
async function loadVoiceDNA(personaId = 'ferni'): Promise<VoiceDNA | null> {
  const content = await loadPersonaContent<VoiceDNA>(personaId, 'voice_dna');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<VoiceDNA>('ferni', 'voice_dna');
  }
  return null;
}

/**
 * Load predictive intelligence content for a specific persona
 * Used for pattern recognition and proactive follow-ups
 */
export async function loadPredictiveIntelligence(
  personaId = 'ferni'
): Promise<PredictiveIntelligence | null> {
  const content = await loadPersonaContent<PredictiveIntelligence>(
    personaId,
    'predictive-intelligence' // the bundle loader's key (bundles/loader.ts), #2636
  );
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<PredictiveIntelligence>('ferni', 'predictive-intelligence');
  }
  return null;
}

/**
 * Load sensory moments content for a specific persona
 * Used for embodied awareness and grounding
 */
async function loadSensoryMoments(personaId = 'ferni'): Promise<SensoryMoments | null> {
  const content = await loadPersonaContent<SensoryMoments>(personaId, 'sensory_moments');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<SensoryMoments>('ferni', 'sensory_moments');
  }
  return null;
}

/**
 * Load team coordination content for a specific persona
 * Used for handoff routing and team awareness
 */
async function loadTeamCoordination(personaId = 'ferni'): Promise<TeamCoordination | null> {
  const content = await loadPersonaContent<TeamCoordination>(personaId, 'team_coordination');
  if (content) return content;

  // Fall back to Ferni
  if (personaId !== 'ferni') {
    return loadPersonaContent<TeamCoordination>('ferni', 'team_coordination');
  }
  return null;
}

// ============================================================================
// HELPER: GET RANDOM PHRASE
// ============================================================================

/**
 * Get a random phrase from an array (with SSML support)
 */
export function getRandomPhrase(phrases: string[] | undefined): string | null {
  if (!phrases || phrases.length === 0) {
    return null;
  }
  return phrases[Math.floor(Math.random() * phrases.length)];
}

/**
 * Strip SSML tags from a phrase for context injection
 * (SSML is for TTS, not for LLM context)
 */
export function stripSsml(phrase: string): string {
  return phrase
    .replace(/<break[^>]*>/g, ' ')
    .replace(/<\/?[^>]+(>|$)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Get a random phrase, stripped of SSML for LLM context
 */
function getRandomPhraseClean(phrases: string[] | undefined): string | null {
  const phrase = getRandomPhrase(phrases);
  return phrase ? stripSsml(phrase) : null;
}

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
