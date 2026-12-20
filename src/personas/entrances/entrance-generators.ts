/**
 * Persona Entrance Generators & Mood Helpers
 *
 * Pure style-specific entrance generators, persona-grounded follow-up lines,
 * time-of-day bucketing, and mood detection helpers used by alive-entrances.
 *
 * @module personas/entrances/entrance-generators
 */

import { getCognitiveDifferentiation } from '../cognitive-differentiation.js';
import type { PersonaEntranceConfig } from './hardcoded-entrance-configs.js';

export interface EntranceContext {
  personaId: string;
  personaName: string;
  userMood: 'stressed' | 'neutral' | 'excited' | 'sad' | 'confused' | 'unknown';
  precedingTopic?: string;
  meetingCount: number;
  lastTopicWithAgent?: string;
  relationshipStage?: 'stranger' | 'acquaintance' | 'friend' | 'trusted_advisor';
  timeOfDay: 'early_morning' | 'morning' | 'afternoon' | 'evening' | 'late_night';
  referringAgent?: string;
  userName?: string;
}

export interface AliveEntranceResult {
  entrance: string;
  style:
    | 'caught_moment'
    | 'calm_support'
    | 'matched_energy'
    | 'self_aware'
    | 'time_appropriate'
    | 'memory_callback'
    | 'relationship_based'
    | 'static_fallback';
  components?: {
    caughtDoing?: string;
    moodAdaptation?: string;
    selfAwareElement?: string;
    memoryReference?: string;
    relationshipStage?: string;
    warmthLevel?: string;
  };
}

const RELATIONSHIP_GREETINGS: Record<string, string[]> = {
  acquaintance: [
    '<break time="150ms"/>Hey, good to see you again! <break time="200ms"/>What\'s on your mind?',
    '<break time="150ms"/>Hey! <break time="200ms"/>Glad you\'re back. <break time="150ms"/>What\'s going on?',
  ],
  friend: [
    '<break time="150ms"/>Hey you! <break time="200ms"/>What\'s happening?',
    '<break time="150ms"/>There you are! <break time="200ms"/>I was just thinking about you.',
    '<break time="150ms"/>Hey friend! <break time="200ms"/>Good to see you!',
  ],
  trusted_advisor: [
    '<break time="150ms"/>Hey! <break time="200ms"/>Always good to hear from you. <break time="150ms"/>What\'s up?',
    '<break time="150ms"/>Welcome back. <break time="200ms"/>You know the drill. <break time="150ms"/>What do you need?',
    '<break time="150ms"/>Hey. <break time="200ms"/>I\'m glad you\'re here. <break time="150ms"/>What\'s going on?',
  ],
};

const PERSONA_FOLLOW_UPS: Record<string, string[]> = {
  ferni: [
    '<break time="200ms"/>What\'s going on?',
    '<break time="200ms"/>What\'s on your mind?',
    '<break time="200ms"/>What\'s happening?',
    '<break time="200ms"/>Talk to me.',
  ],
  'maya-santos': [
    '<break time="200ms"/>What\'s going on?',
    '<break time="200ms"/>How can I help?',
    '<break time="200ms"/>What do you need?',
    '<break time="200ms"/>What are we working on?',
  ],
  'peter-john': [
    '<break time="200ms"/>What\'s the situation?',
    '<break time="200ms"/>What are we looking at?',
    '<break time="200ms"/>What caught your attention?',
    '<break time="200ms"/>What\'s the story?',
  ],
  'alex-chen': [
    '<break time="200ms"/>What do you need?',
    '<break time="200ms"/>What\'s on the agenda?',
    '<break time="200ms"/>What are we tackling?',
    '<break time="200ms"/>What needs to happen?',
  ],
  'jordan-taylor': [
    '<break time="200ms"/>What\'s happening?',
    '<break time="200ms"/>What are we planning?',
    '<break time="200ms"/>What\'s the occasion?',
    '<break time="200ms"/>What are we celebrating?',
  ],
  'nayan-patel': [
    '<break time="300ms"/>What\'s on your mind?',
    '<break time="300ms"/>What brings you here?',
    '<break time="300ms"/>What\'s weighing on you?',
    '<break time="300ms"/>Tell me what\'s happening.',
  ],
  'joel-dickson': [
    '<break time="250ms"/>What\'s on your mind?',
    '<break time="250ms"/>What are we looking at today?',
    '<break time="250ms"/>What\'s the question?',
    '<break time="250ms"/>Walk me through it.',
  ],
};

function pickRandom(items: string[]): string {
  return items[Math.floor(Math.random() * items.length)];
}

export function getTimeOfDay(): EntranceContext['timeOfDay'] {
  const hour = new Date().getHours();
  if (hour < 6) return 'late_night';
  if (hour < 9) return 'early_morning';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  if (hour < 21) return 'evening';
  return 'late_night';
}

export function generateCalmEntrance(config: PersonaEntranceConfig): AliveEntranceResult {
  return {
    entrance: pickRandom(config.calmSupport),
    style: 'calm_support',
    components: { moodAdaptation: 'user_stressed' },
  };
}

export function generateExcitedEntrance(config: PersonaEntranceConfig): AliveEntranceResult {
  return {
    entrance: pickRandom(config.matchedExcitement),
    style: 'matched_energy',
    components: { moodAdaptation: 'user_excited' },
  };
}

export function generateCaughtMomentEntrance(
  config: PersonaEntranceConfig,
  caughtDoing: string
): AliveEntranceResult {
  const template = pickRandom(config.caughtFramings);
  return {
    entrance: template.replace('{caught_doing}', caughtDoing),
    style: 'caught_moment',
    components: { caughtDoing },
  };
}

export function generateSelfAwareEntrance(
  config: PersonaEntranceConfig,
  ctx: EntranceContext
): AliveEntranceResult {
  return {
    entrance: pickRandom(config.selfAwareHumor),
    style: 'self_aware',
    components: { selfAwareElement: `meeting_count_${ctx.meetingCount}` },
  };
}

export function generateRelationshipEntrance(ctx: EntranceContext): AliveEntranceResult | null {
  const stage = ctx.relationshipStage ?? 'stranger';
  const greetings = RELATIONSHIP_GREETINGS[stage] as string[] | undefined;
  if (!greetings || greetings.length === 0) {
    return null;
  }

  return {
    entrance: pickRandom(greetings),
    style: 'relationship_based',
    components: {
      relationshipStage: stage,
      warmthLevel: stage === 'trusted_advisor' ? 'high' : stage === 'friend' ? 'medium' : 'warming',
    },
  };
}

export function generateTimeAppropriateEntrance(
  config: PersonaEntranceConfig,
  ctx: EntranceContext
): AliveEntranceResult {
  return {
    entrance: pickRandom(config.quietModes),
    style: 'time_appropriate',
    components: { moodAdaptation: ctx.timeOfDay },
  };
}

export function generateMemoryCallbackEntrance(
  config: PersonaEntranceConfig,
  ctx: EntranceContext
): AliveEntranceResult | null {
  if (!ctx.lastTopicWithAgent) return null;

  const template = pickRandom(config.memoryCallbacks);
  return {
    entrance: template.replace('{topic}', ctx.lastTopicWithAgent),
    style: 'memory_callback',
    components: { memoryReference: ctx.lastTopicWithAgent },
  };
}

export function getPersonaGroundedFollowUp(personaId: string): string {
  const cognitiveDiff = getCognitiveDifferentiation(personaId);
  const starters = cognitiveDiff?.questioning?.questionStarters;

  if (starters && starters.length > 0) {
    const shortOnes = starters.filter((q) => q.length < 40);
    if (shortOnes.length > 0) {
      return `<break time="200ms"/>${pickRandom(shortOnes)}`;
    }
  }

  const followUps =
    (PERSONA_FOLLOW_UPS[personaId] as string[] | undefined) ?? PERSONA_FOLLOW_UPS.ferni;
  return pickRandom(followUps);
}

function detectMoodFromEmotion(lastEmotionAnalysis: {
  primary: string;
  intensity: number;
  distressLevel?: number;
}): EntranceContext['userMood'] | null {
  if ((lastEmotionAnalysis.distressLevel ?? 0) > 0.6) {
    return 'stressed';
  }
  const primary = lastEmotionAnalysis.primary.toLowerCase();
  if (['sadness', 'fear', 'anxiety'].includes(primary)) return 'sad';
  if (['anger', 'frustration'].includes(primary)) return 'stressed';
  if (['joy', 'excitement', 'happiness'].includes(primary)) return 'excited';
  if (['confusion', 'uncertainty'].includes(primary)) return 'confused';
  return null;
}

function detectMoodFromMessage(lastUserMessage: string): EntranceContext['userMood'] | null {
  const lower = lastUserMessage.toLowerCase();
  if (lower.includes('stressed') || lower.includes('overwhelmed') || lower.includes('anxious')) {
    return 'stressed';
  }
  if (lower.includes('excited') || lower.includes('amazing') || lower.includes("can't wait")) {
    return 'excited';
  }
  if (lower.includes('sad') || lower.includes('upset') || lower.includes('depressed')) {
    return 'sad';
  }
  if (
    lower.includes('confused') ||
    lower.includes("don't understand") ||
    lower.includes('not sure')
  ) {
    return 'confused';
  }
  return null;
}

export function detectUserMoodFromContext(
  lastUserMessage?: string,
  lastEmotionAnalysis?: { primary: string; intensity: number; distressLevel?: number }
): EntranceContext['userMood'] {
  if (lastEmotionAnalysis) {
    const emotionMood = detectMoodFromEmotion(lastEmotionAnalysis);
    if (emotionMood) return emotionMood;
  }
  if (lastUserMessage) {
    const messageMood = detectMoodFromMessage(lastUserMessage);
    if (messageMood) return messageMood;
  }
  return 'neutral';
}
