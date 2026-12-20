/**
 * Alive Entrance Generators (pure move from alive-entrances.ts)
 */

import { getCognitiveDifferentiation } from '../cognitive-differentiation.js';
import type { AliveEntranceResult, EntranceContext, PersonaEntranceConfig } from './types.js';

export function getTimeOfDay(): EntranceContext['timeOfDay'] {
  const hour = new Date().getHours();
  if (hour < 6) return 'late_night';
  if (hour < 9) return 'early_morning';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  if (hour < 21) return 'evening';
  return 'late_night';
}

/**
 * Generate entrance when user is stressed - come in calm and supportive
 */
export function generateCalmEntrance(
  config: PersonaEntranceConfig,
  ctx: EntranceContext
): AliveEntranceResult {
  const entrance = config.calmSupport[Math.floor(Math.random() * config.calmSupport.length)];

  return {
    entrance,
    style: 'calm_support',
    components: {
      moodAdaptation: 'user_stressed',
    },
  };
}

/**
 * Generate entrance that matches user's excitement
 */
export function generateExcitedEntrance(
  config: PersonaEntranceConfig,
  ctx: EntranceContext
): AliveEntranceResult {
  const entrance =
    config.matchedExcitement[Math.floor(Math.random() * config.matchedExcitement.length)];

  return {
    entrance,
    style: 'matched_energy',
    components: {
      moodAdaptation: 'user_excited',
    },
  };
}

/**
 * Generate "caught in a moment" entrance using quirks data
 */
export function generateCaughtMomentEntrance(
  config: PersonaEntranceConfig,
  ctx: EntranceContext,
  caughtDoing: string
): AliveEntranceResult {
  const template = config.caughtFramings[Math.floor(Math.random() * config.caughtFramings.length)];
  const entrance = template.replace('{caught_doing}', caughtDoing);

  return {
    entrance,
    style: 'caught_moment',
    components: {
      caughtDoing,
    },
  };
}

/**
 * Generate self-aware entrance for repeat visitors
 */
export function generateSelfAwareEntrance(
  config: PersonaEntranceConfig,
  ctx: EntranceContext
): AliveEntranceResult {
  const entrance = config.selfAwareHumor[Math.floor(Math.random() * config.selfAwareHumor.length)];

  return {
    entrance,
    style: 'self_aware',
    components: {
      selfAwareElement: `meeting_count_${ctx.meetingCount}`,
    },
  };
}

/**
 * Generate relationship-based entrance based on relationship stage
 * Uses the relationship_based greetings from v2 greetings.json
 */
export function generateRelationshipEntrance(
  config: PersonaEntranceConfig,
  ctx: EntranceContext
): AliveEntranceResult | null {
  // Map relationship stage to greeting category
  const relationshipGreetings: Record<string, string[]> = {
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

  const stage = ctx.relationshipStage || 'stranger';
  const greetings = relationshipGreetings[stage];

  if (!greetings || greetings.length === 0) {
    return null;
  }

  const entrance = greetings[Math.floor(Math.random() * greetings.length)];

  return {
    entrance,
    style: 'relationship_based',
    components: {
      relationshipStage: stage,
      warmthLevel: stage === 'trusted_advisor' ? 'high' : stage === 'friend' ? 'medium' : 'warming',
    },
  };
}

/**
 * Generate time-appropriate entrance (late night, early morning)
 */
export function generateTimeAppropriateEntrance(
  config: PersonaEntranceConfig,
  ctx: EntranceContext
): AliveEntranceResult {
  const entrance = config.quietModes[Math.floor(Math.random() * config.quietModes.length)];

  return {
    entrance,
    style: 'time_appropriate',
    components: {
      moodAdaptation: ctx.timeOfDay,
    },
  };
}

/**
 * Generate entrance that references previous conversation
 */
export function generateMemoryCallbackEntrance(
  config: PersonaEntranceConfig,
  ctx: EntranceContext
): AliveEntranceResult | null {
  if (!ctx.lastTopicWithAgent) return null;

  const template =
    config.memoryCallbacks[Math.floor(Math.random() * config.memoryCallbacks.length)];
  const entrance = template.replace('{topic}', ctx.lastTopicWithAgent);

  return {
    entrance,
    style: 'memory_callback',
    components: {
      memoryReference: ctx.lastTopicWithAgent,
    },
  };
}

// ============================================================================
// PERSONA-GROUNDED FOLLOW-UPS
// ============================================================================

/**
 * Get a follow-up question that matches the persona's voice
 * Uses cognitive profiles so each persona asks in their natural style
 */
export function getPersonaGroundedFollowUp(personaId: string): string {
  const cognitiveDiff = getCognitiveDifferentiation(personaId);

  // Persona-specific follow-up questions based on their cognitive style
  const personaFollowUps: Record<string, string[]> = {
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

  // Use cognitive profile question starters if available
  if (
    cognitiveDiff?.questioning?.questionStarters &&
    cognitiveDiff.questioning.questionStarters.length > 0
  ) {
    // Pick a short one (first word + context) for entrance
    const starters = cognitiveDiff.questioning.questionStarters;
    const shortOnes = starters.filter((q) => q.length < 40);
    if (shortOnes.length > 0) {
      const starter = shortOnes[Math.floor(Math.random() * shortOnes.length)];
      return `<break time="200ms"/>${starter}`;
    }
  }

  // Use persona-specific follow-ups
  const followUps = personaFollowUps[personaId] || personaFollowUps['ferni'];
  return followUps[Math.floor(Math.random() * followUps.length)];
}
