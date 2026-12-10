/**
 * PersonaPlex Voice & Prosodic Conditioning Profiles.
 *
 * Defines distinct hybrid text-role + acoustic prosody profiles for the six
 * core Ferni teammates (Ferni, Maya, Peter, Alex, Jordan, Nayan), aligned with
 * each persona's manifest voice parameters and wired into the Speech Director's
 * persona-delivery and voice-loading layer.
 *
 * @module speech/voice-profiles/persona-plex-profiles
 */

type PlexStableEmotion =
  'calm' | 'content' | 'curious' | 'affectionate' | 'sympathetic' | 'contemplative';

type CorePersonaPlexId =
  'ferni' | 'maya-santos' | 'peter-john' | 'alex-chen' | 'jordan-taylor' | 'nayan-patel';

type PersonaPlexPauseStyle =
  | 'warm_unhurried'
  | 'crisp_energetic'
  | 'analytical_steady'
  | 'efficient_composed'
  | 'upbeat_rhythmic'
  | 'contemplative_spacious';

export interface PersonaPlexProfile {
  readonly personaId: CorePersonaPlexId;
  readonly displayName: 'Ferni' | 'Maya' | 'Peter' | 'Alex' | 'Jordan' | 'Nayan';
  readonly roleConditioningTag: string;
  readonly voicePromptKey: string;
  readonly restingSpeed: number;
  readonly speedBand: readonly [number, number];
  readonly restingVolume: number;
  readonly pitchRegisterSt: number;
  readonly pauseStyle: PersonaPlexPauseStyle;
  readonly defaultEmotion: PlexStableEmotion;
  readonly allowedEmotions: readonly PlexStableEmotion[];
  readonly turnLatencyTargetMs: number;
  readonly backchannelWarmth: number;
}

const PROFILES: Readonly<Record<CorePersonaPlexId, PersonaPlexProfile>> = {
  ferni: {
    personaId: 'ferni',
    displayName: 'Ferni',
    roleConditioningTag: 'warm_grounded_life_coach',
    voicePromptKey: 'FERNI_VOICE_ID',
    restingSpeed: 0.98,
    speedBand: [0.88, 1.08],
    restingVolume: 1.0,
    pitchRegisterSt: -0.5,
    pauseStyle: 'warm_unhurried',
    defaultEmotion: 'affectionate',
    allowedEmotions: ['affectionate', 'calm', 'content', 'curious', 'sympathetic', 'contemplative'],
    turnLatencyTargetMs: 110,
    backchannelWarmth: 0.92,
  },
  'maya-santos': {
    personaId: 'maya-santos',
    displayName: 'Maya',
    roleConditioningTag: 'encouraging_practical_habits_coach',
    voicePromptKey: 'MAYA_SANTOS_VOICE_ID',
    restingSpeed: 1.0,
    speedBand: [0.93, 1.06],
    restingVolume: 1.0,
    pitchRegisterSt: 0.8,
    pauseStyle: 'crisp_energetic',
    defaultEmotion: 'content',
    allowedEmotions: ['content', 'curious', 'affectionate', 'sympathetic', 'calm'],
    turnLatencyTargetMs: 100,
    backchannelWarmth: 0.88,
  },
  'peter-john': {
    personaId: 'peter-john',
    displayName: 'Peter',
    roleConditioningTag: 'inquisitive_clear_research_analyst',
    voicePromptKey: 'PETER_JOHN_VOICE_ID',
    restingSpeed: 1.03,
    speedBand: [0.95, 1.08],
    restingVolume: 1.0,
    pitchRegisterSt: 0.2,
    pauseStyle: 'analytical_steady',
    defaultEmotion: 'curious',
    allowedEmotions: ['curious', 'content', 'contemplative', 'calm', 'sympathetic'],
    turnLatencyTargetMs: 120,
    backchannelWarmth: 0.72,
  },
  'alex-chen': {
    personaId: 'alex-chen',
    displayName: 'Alex',
    roleConditioningTag: 'composed_crisp_communications_lead',
    voicePromptKey: 'ALEX_CHEN_VOICE_ID',
    restingSpeed: 0.98,
    speedBand: [0.95, 1.02],
    restingVolume: 1.0,
    pitchRegisterSt: -0.2,
    pauseStyle: 'efficient_composed',
    defaultEmotion: 'calm',
    allowedEmotions: ['calm', 'content', 'curious', 'sympathetic'],
    turnLatencyTargetMs: 90,
    backchannelWarmth: 0.68,
  },
  'jordan-taylor': {
    personaId: 'jordan-taylor',
    displayName: 'Jordan',
    roleConditioningTag: 'upbeat_organized_milestone_planner',
    voicePromptKey: 'JORDAN_TAYLOR_VOICE_ID',
    restingSpeed: 1.06,
    speedBand: [0.98, 1.12],
    restingVolume: 1.0,
    pitchRegisterSt: 1.1,
    pauseStyle: 'upbeat_rhythmic',
    defaultEmotion: 'content',
    allowedEmotions: ['content', 'curious', 'affectionate', 'calm'],
    turnLatencyTargetMs: 85,
    backchannelWarmth: 0.86,
  },
  'nayan-patel': {
    personaId: 'nayan-patel',
    displayName: 'Nayan',
    roleConditioningTag: 'unhurried_contemplative_wisdom_guide',
    voicePromptKey: 'NAYAN_PATEL_VOICE_ID',
    restingSpeed: 0.85,
    speedBand: [0.8, 0.93],
    restingVolume: 0.92,
    pitchRegisterSt: -1.4,
    pauseStyle: 'contemplative_spacious',
    defaultEmotion: 'contemplative',
    allowedEmotions: ['contemplative', 'calm', 'affectionate', 'content', 'sympathetic'],
    turnLatencyTargetMs: 160,
    backchannelWarmth: 0.8,
  },
};

const ALIAS_TO_CANONICAL: Readonly<Record<string, CorePersonaPlexId>> = {
  ferni: 'ferni',
  maya: 'maya-santos',
  'maya-santos': 'maya-santos',
  peter: 'peter-john',
  'peter-john': 'peter-john',
  alex: 'alex-chen',
  'alex-chen': 'alex-chen',
  jordan: 'jordan-taylor',
  'jordan-taylor': 'jordan-taylor',
  nayan: 'nayan-patel',
  'nayan-patel': 'nayan-patel',
};

/** Resolve the PersonaPlex profile for a canonical id or alias (e.g. 'maya' -> 'maya-santos'). */
export function getPersonaPlexProfile(
  personaId: string | undefined
): PersonaPlexProfile | undefined {
  if (!personaId) return undefined;
  const key = personaId.trim().toLowerCase();
  const canonical = Object.hasOwn(ALIAS_TO_CANONICAL, key) ? ALIAS_TO_CANONICAL[key] : undefined;
  return canonical ? PROFILES[canonical] : undefined;
}

/** All six core PersonaPlex profiles in canonical team order. */
export function listPersonaPlexProfiles(): readonly PersonaPlexProfile[] {
  return Object.values(PROFILES);
}
