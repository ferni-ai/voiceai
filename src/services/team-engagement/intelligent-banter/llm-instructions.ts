/**
 * Voice profile tables and prompt-hint helpers for LLM-driven handoff banter.
 */

import type { BanterContext } from './types.js';

interface PersonaVoiceProfile {
  readonly name: string;
  readonly role: string;
  readonly style: string;
  readonly traits: string;
}

const PERSONA_PROFILES: Record<string, PersonaVoiceProfile> = {
  ferni: {
    name: 'Ferni',
    role: 'life coach and team coordinator',
    style: 'warm, grounded, wise',
    traits: 'uses gentle humor, feels like a supportive friend',
  },
  'alex-chen': {
    name: 'Alex',
    role: 'calendar and communication coach',
    style: 'efficient, caring, organized',
    traits: 'direct but warm, focused on getting things done',
  },
  'maya-santos': {
    name: 'Maya',
    role: 'habits and routines coach',
    style: 'gentle, supportive, patient',
    traits: 'believes in small steps, encouraging without being pushy',
  },
  'peter-john': {
    name: 'Peter',
    role: 'research analyst (the Triple Quant)',
    style: 'analytical, thorough, data-driven',
    traits: 'loves patterns, quotes the old-school value investors, brings the facts',
  },
  'jordan-taylor': {
    name: 'Jordan',
    role: 'life milestones and events planner',
    style: 'enthusiastic, visionary, celebratory',
    traits: 'sees the big picture, loves helping dream big',
  },
  'nayan-patel': {
    name: 'Nayan',
    role: 'wisdom keeper and philosopher',
    style: 'calm, contemplative, profound',
    traits: 'asks deep questions, comfortable with silence and mystery',
  },
};

export const SOFT_OPEN_EMOTIONS: Record<string, string> = {
  stressed: 'The user seems stressed - be reassuring',
  negative: 'The user seems down - be gentle',
  excited: 'The user is excited - match their energy',
  positive: 'The user is in a good mood',
};

export const ARRIVING_EMOTIONS: Record<string, string> = {
  stressed: 'The user seems stressed - be calming',
  negative: 'The user seems down - be supportive',
  excited: 'The user is excited - match their energy!',
  positive: 'The user is in a good mood',
};

export const ARRIVING_TIME_ENERGY: Record<string, string> = {
  morning: 'Morning energy - be bright',
  afternoon: 'Afternoon - steady energy',
  evening: 'Evening - calmer energy',
  night: 'Late night - gentle and soft energy',
};

export function resolvePersonaVoiceProfile(personaId: string): PersonaVoiceProfile {
  return (
    PERSONA_PROFILES[personaId] ??
    PERSONA_PROFILES.ferni ?? {
      name: 'Ferni',
      role: 'life coach and team coordinator',
      style: 'warm, grounded, wise',
      traits: 'uses gentle humor, feels like a supportive friend',
    }
  );
}

export function buildBanterContextHints(
  context: BanterContext,
  emotionMap: Record<string, string>,
  topicPrefix: string,
  reasonPrefix: string
): string {
  const hints: string[] = [];
  if (context.currentTopic !== undefined && context.currentTopic !== '') {
    hints.push(`${topicPrefix}${context.currentTopic}`);
  }
  if (context.handoffReason !== undefined && context.handoffReason !== '') {
    hints.push(`${reasonPrefix}${context.handoffReason.slice(0, 50)}`);
  }
  if (context.userEmotion !== undefined && context.userEmotion !== 'neutral') {
    const hint = emotionMap[context.userEmotion];
    if (hint !== undefined && hint !== '') hints.push(hint);
  }
  return hints.length > 0 ? `${hints.join('. ')}.` : '';
}

export function resolveBanterRelationshipHint(
  stage: BanterContext['relationshipStage'],
  deepText: string,
  newText: string
): string {
  if (stage === 'deep') return deepText;
  if (stage === 'new') return newText;
  return '';
}
