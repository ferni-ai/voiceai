/**
 * Domain-specific persona behavior content loaders.
 *
 * Each loader attempts the requested persona first and falls back to Ferni
 * when the persona does not define the requested behavior file.
 *
 * @module PersonaContentLoader/DomainLoaders
 */

import { getRandomPhrase, loadWithFerniFallback } from './cache.js';
import type {
  EmotionalIntelligence,
  INoticePower,
  LateNightPresence,
  SilenceResponses,
  SuperhumanInsights,
  TrustPhrases,
} from './core-types.js';
import type {
  BetterThanHuman,
  EnergyMatching,
  LaughterContagion,
  Quirks,
  SecretModes,
  SpeechImperfections,
} from './human-types.js';
import type {
  ConnectionVoice,
  DifficultConversationsVoice,
  LifeTransitionsVoice,
  QuietGrowthVoice,
  SecondChancesVoice,
} from './coaching-types.js';
import type {
  Affirmation,
  Backchannels,
  BreathSounds,
  Catchphrases,
  CoachingModes,
  Goodbyes,
  OutreachVoice,
  PetPeeves,
  WittyRemarks,
} from './voice-types.js';
import type {
  InsightBriefing,
  PredictiveIntelligence,
  SensoryMoments,
  TeamCoordination,
  VoiceDNA,
} from './intelligence-types.js';

// Core behavior loaders
export const loadTrustPhrases = (personaId = 'ferni'): Promise<TrustPhrases | null> =>
  loadWithFerniFallback<TrustPhrases>(
    personaId,
    'trust_phrases',
    'No trust phrases for persona, falling back to Ferni'
  );

export const loadLateNightPresence = (personaId = 'ferni'): Promise<LateNightPresence | null> =>
  loadWithFerniFallback<LateNightPresence>(personaId, 'late_night_presence');

export const loadEmotionalIntelligence = (
  personaId = 'ferni'
): Promise<EmotionalIntelligence | null> =>
  loadWithFerniFallback<EmotionalIntelligence>(personaId, 'emotional_intelligence');

export const loadINoticePower = (personaId = 'ferni'): Promise<INoticePower | null> =>
  loadWithFerniFallback<INoticePower>(personaId, 'i_notice_power');

export const loadSuperhumanInsights = (personaId = 'ferni'): Promise<SuperhumanInsights | null> =>
  loadWithFerniFallback<SuperhumanInsights>(personaId, 'superhuman_insights');

export const loadSilenceResponses = (personaId = 'ferni'): Promise<SilenceResponses | null> =>
  loadWithFerniFallback<SilenceResponses>(personaId, 'silence_responses');

// Life coaching domain loaders
export const loadSecondChancesVoice = (personaId = 'ferni'): Promise<SecondChancesVoice | null> =>
  loadWithFerniFallback<SecondChancesVoice>(personaId, 'second_chances_voice');

export const loadConnectionVoice = (personaId = 'ferni'): Promise<ConnectionVoice | null> =>
  loadWithFerniFallback<ConnectionVoice>(personaId, 'connection_voice');

export const loadDifficultConversationsVoice = (
  personaId = 'ferni'
): Promise<DifficultConversationsVoice | null> =>
  loadWithFerniFallback<DifficultConversationsVoice>(personaId, 'difficult_conversations_voice');

export const loadLifeTransitionsVoice = (
  personaId = 'ferni'
): Promise<LifeTransitionsVoice | null> =>
  loadWithFerniFallback<LifeTransitionsVoice>(personaId, 'life_transitions_voice');

export const loadQuietGrowthVoice = (personaId = 'ferni'): Promise<QuietGrowthVoice | null> =>
  loadWithFerniFallback<QuietGrowthVoice>(personaId, 'quiet_growth_voice');

// Handoff & cross-persona loaders
export const loadInsightBriefing = (personaId = 'ferni'): Promise<InsightBriefing | null> =>
  loadWithFerniFallback<InsightBriefing>(personaId, 'insight_briefing');

/** Get a random handoff greeting template for a persona receiving from another persona. */
export async function getHandoffGreeting(
  receivingPersonaId: string,
  fromPersonaId: string
): Promise<string | null> {
  const briefing = await loadInsightBriefing(receivingPersonaId);
  if (!briefing?.handoff_greetings) return null;

  const greetingKey =
    `from_${fromPersonaId.replace(/-/g, '_')}` as keyof typeof briefing.handoff_greetings;
  const greetings = briefing.handoff_greetings[greetingKey] ?? briefing.handoff_greetings.generic;

  return getRandomPhrase(greetings);
}

// Deep human system loaders
export const loadQuirks = (personaId = 'ferni'): Promise<Quirks | null> =>
  loadWithFerniFallback<Quirks>(personaId, 'quirks');

export const loadSecretModes = (personaId = 'ferni'): Promise<SecretModes | null> =>
  loadWithFerniFallback<SecretModes>(personaId, 'secret_modes');

export const loadBetterThanHuman = (personaId = 'ferni'): Promise<BetterThanHuman | null> =>
  loadWithFerniFallback<BetterThanHuman>(personaId, 'better_than_human');

export const loadSpeechImperfections = (personaId = 'ferni'): Promise<SpeechImperfections | null> =>
  loadWithFerniFallback<SpeechImperfections>(personaId, 'speech_imperfections');

export const loadLaughterContagion = (personaId = 'ferni'): Promise<LaughterContagion | null> =>
  loadWithFerniFallback<LaughterContagion>(personaId, 'laughter_contagion');

export const loadEnergyMatching = (personaId = 'ferni'): Promise<EnergyMatching | null> =>
  loadWithFerniFallback<EnergyMatching>(personaId, 'energy_matching');

// Voice & conversational wiring loaders
export const loadBackchannels = (personaId = 'ferni'): Promise<Backchannels | null> =>
  loadWithFerniFallback<Backchannels>(personaId, 'backchannels');

export const loadCatchphrases = (personaId = 'ferni'): Promise<Catchphrases | null> =>
  loadWithFerniFallback<Catchphrases>(personaId, 'catchphrases');

export const loadGoodbyes = (personaId = 'ferni'): Promise<Goodbyes | null> =>
  loadWithFerniFallback<Goodbyes>(personaId, 'goodbyes');

export const loadPetPeeves = (personaId = 'ferni'): Promise<PetPeeves | null> =>
  loadWithFerniFallback<PetPeeves>(personaId, 'pet_peeves');

export const loadWittyRemarks = (personaId = 'ferni'): Promise<WittyRemarks | null> =>
  loadWithFerniFallback<WittyRemarks>(personaId, 'witty_remarks');

export const loadAffirmation = (personaId = 'ferni'): Promise<Affirmation | null> =>
  loadWithFerniFallback<Affirmation>(personaId, 'affirmation');

export const loadBreathSounds = (personaId = 'ferni'): Promise<BreathSounds | null> =>
  loadWithFerniFallback<BreathSounds>(personaId, 'breath_sounds');

export const loadCoachingModes = (personaId = 'ferni'): Promise<CoachingModes | null> =>
  loadWithFerniFallback<CoachingModes>(personaId, 'coaching_modes');

export const loadOutreachVoice = (personaId = 'ferni'): Promise<OutreachVoice | null> =>
  loadWithFerniFallback<OutreachVoice>(personaId, 'outreach_voice');

export const loadVoiceDNA = (personaId = 'ferni'): Promise<VoiceDNA | null> =>
  loadWithFerniFallback<VoiceDNA>(personaId, 'voice_dna');

export const loadPredictiveIntelligence = (
  personaId = 'ferni'
): Promise<PredictiveIntelligence | null> =>
  // The bundle loader's key is hyphenated (bundles/loader.ts), #2636
  loadWithFerniFallback<PredictiveIntelligence>(personaId, 'predictive-intelligence');

export const loadSensoryMoments = (personaId = 'ferni'): Promise<SensoryMoments | null> =>
  loadWithFerniFallback<SensoryMoments>(personaId, 'sensory_moments');

export const loadTeamCoordination = (personaId = 'ferni'): Promise<TeamCoordination | null> =>
  loadWithFerniFallback<TeamCoordination>(personaId, 'team_coordination');
