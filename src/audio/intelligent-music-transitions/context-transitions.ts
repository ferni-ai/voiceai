/**
 * Context-driven music transition generators routed by why music started.
 */

import type { MusicSessionContext } from '../music-session-context.js';
import { getPersonaPhrase } from './persona-phrases.js';
import { generateTopicCallback } from './topic-callbacks.js';
import type { TransitionInput, TransitionResult } from './types.js';

function generateEmotionalProcessingTransition(
  personaId: string,
  relationshipStage?: string
): TransitionResult {
  const isDeepRelationship = relationshipStage === 'friend' || relationshipStage === 'close_friend';
  const roll = Math.random();

  if (roll < 0.6) {
    return {
      shouldSpeak: false,
      reasoning: 'Heavy emotional moment — silence is most supportive',
      confidence: 0.85,
      transitionType: 'silence',
    };
  }
  if (roll < 0.9) {
    return {
      shouldSpeak: true,
      phrase: getPersonaPhrase(personaId, 'presence'),
      reasoning: 'Emotional moment — minimal presence to show support',
      confidence: 0.75,
      transitionType: 'presence',
    };
  }
  if (isDeepRelationship) {
    return {
      shouldSpeak: true,
      phrase: getPersonaPhrase(personaId, 'check_in'),
      reasoning: 'Deep relationship — gentle check-in appropriate',
      confidence: 0.7,
      transitionType: 'check_in',
    };
  }
  return {
    shouldSpeak: false,
    reasoning: 'Early relationship + emotional moment — silence is safer',
    confidence: 0.8,
    transitionType: 'silence',
  };
}

function generateCelebrationTransition(personaId: string): TransitionResult {
  if (Math.random() < 0.2) {
    return {
      shouldSpeak: false,
      reasoning: 'Let the celebratory moment linger',
      confidence: 0.7,
      transitionType: 'silence',
    };
  }
  return {
    shouldSpeak: true,
    phrase: getPersonaPhrase(personaId, 'celebration_close'),
    reasoning: 'Celebration — match the energy, close with enthusiasm',
    confidence: 0.85,
    transitionType: 'celebration_close',
  };
}

function generateThinkingTransition(
  context: MusicSessionContext,
  personaId: string
): TransitionResult {
  if (context.topicBeforeMusic !== undefined && context.topicBeforeMusic !== '') {
    return {
      shouldSpeak: true,
      phrase: generateTopicCallback(context.topicBeforeMusic),
      reasoning: `Reference the topic they were thinking about: ${context.topicBeforeMusic}`,
      confidence: 0.8,
      transitionType: 'topic_callback',
    };
  }
  return {
    shouldSpeak: true,
    phrase: getPersonaPhrase(personaId, 'invitation'),
    reasoning: 'Thinking music ended — open invitation to continue',
    confidence: 0.7,
    transitionType: 'invitation',
  };
}

function generateUserRequestTransition(
  context: MusicSessionContext,
  personaId: string
): TransitionResult {
  const roll = Math.random();

  if (roll < 0.2) {
    return {
      shouldSpeak: false,
      reasoning: 'User-requested music — brief pause to let them breathe',
      confidence: 0.75,
      transitionType: 'silence',
    };
  }
  if (roll < 0.7) {
    return {
      shouldSpeak: true,
      phrase: getPersonaPhrase(personaId, 'dj_vibes'),
      reasoning: 'DJ vibes - user requested music, offering more',
      confidence: 0.8,
      transitionType: 'dj_vibes',
    };
  }
  if (
    context.wasUserMidThought === true &&
    context.lastUserMessageBeforeMusic !== undefined &&
    context.lastUserMessageBeforeMusic !== ''
  ) {
    return {
      shouldSpeak: true,
      phrase: '<break time="400ms"/>So, <break time="250ms"/>you were saying?',
      reasoning: 'User was mid-thought before music',
      confidence: 0.75,
      transitionType: 'gentle_return',
    };
  }
  return {
    shouldSpeak: true,
    phrase: getPersonaPhrase(personaId, 'gentle_return'),
    reasoning: 'Gentle return after user-requested music',
    confidence: 0.65,
    transitionType: 'gentle_return',
  };
}

function generateGameTransition(): TransitionResult {
  return {
    shouldSpeak: false,
    reasoning: 'Game music — game handler manages flow',
    confidence: 0.9,
    transitionType: 'silence',
  };
}

function generateLateNightTransition(personaId: string): TransitionResult {
  if (Math.random() < 0.7) {
    return {
      shouldSpeak: false,
      reasoning: 'Late night — honor the quiet',
      confidence: 0.8,
      transitionType: 'silence',
    };
  }
  return {
    shouldSpeak: true,
    phrase: getPersonaPhrase(personaId, 'presence'),
    reasoning: 'Late night — soft presence',
    confidence: 0.7,
    transitionType: 'presence',
  };
}

function generateBackgroundTransition(
  context: MusicSessionContext,
  personaId: string,
  isLateNight?: boolean
): TransitionResult {
  if (isLateNight === true) return generateLateNightTransition(personaId);

  const roll = Math.random();
  if (roll < 0.75) {
    return {
      shouldSpeak: false,
      reasoning: 'Background music — silence is natural',
      confidence: 0.75,
      transitionType: 'silence',
    };
  }
  if (roll < 0.9) {
    return {
      shouldSpeak: true,
      phrase: getPersonaPhrase(personaId, 'acknowledgment'),
      reasoning: 'Simple acknowledgment after background music',
      confidence: 0.7,
      transitionType: 'acknowledgment',
    };
  }
  if (context.topicBeforeMusic !== undefined && context.topicBeforeMusic !== '') {
    return {
      shouldSpeak: true,
      phrase: generateTopicCallback(context.topicBeforeMusic),
      reasoning: `Return to topic: ${context.topicBeforeMusic}`,
      confidence: 0.7,
      transitionType: 'topic_callback',
    };
  }
  return {
    shouldSpeak: true,
    phrase: getPersonaPhrase(personaId, 'gentle_return'),
    reasoning: 'Gentle return after background music',
    confidence: 0.65,
    transitionType: 'gentle_return',
  };
}

function generateFallbackTransition(personaId: string): TransitionResult {
  if (Math.random() < 0.85) {
    return {
      shouldSpeak: false,
      reasoning: 'No context — defaulting to silence',
      confidence: 0.5,
      transitionType: 'silence',
    };
  }
  return {
    shouldSpeak: true,
    phrase: getPersonaPhrase(personaId, 'acknowledgment'),
    reasoning: 'No context — simple acknowledgment',
    confidence: 0.5,
    transitionType: 'acknowledgment',
  };
}

/**
 * Generate an intelligent music transition based on session context.
 */
export function getIntelligentMusicTransition(input: TransitionInput): TransitionResult {
  const { musicContext, personaId, relationshipStage, isLateNight } = input;
  if (musicContext === null) return generateFallbackTransition(personaId);

  switch (musicContext.startReason) {
    case 'emotional_processing':
    case 'comfort':
      return generateEmotionalProcessingTransition(personaId, relationshipStage);
    case 'celebration':
      return generateCelebrationTransition(personaId);
    case 'thinking':
      return generateThinkingTransition(musicContext, personaId);
    case 'user_request':
      return generateUserRequestTransition(musicContext, personaId);
    case 'game':
      return generateGameTransition();
    case 'background':
    case 'agent_offer':
    default:
      return generateBackgroundTransition(musicContext, personaId, isLateNight);
  }
}
