/**
 * Generates a specific transition result by transition type (for Thompson Sampling & preferences).
 */

import type { MusicSessionContext } from '../music-session-context.js';
import { getPersonaPhrase } from './persona-phrases.js';
import { generateTopicCallback } from './topic-callbacks.js';
import type { TransitionResult, TransitionType } from './types.js';

interface SpokenTransitionSpec {
  readonly phraseType: TransitionType;
  readonly reasoning: string;
  readonly confidence: number;
  readonly transitionType: TransitionType;
}

const SPOKEN_SPECS: Partial<Record<TransitionType, SpokenTransitionSpec>> = {
  presence: {
    phraseType: 'presence',
    reasoning: 'User-learned preference: minimal presence',
    confidence: 0.8,
    transitionType: 'presence',
  },
  gentle_return: {
    phraseType: 'gentle_return',
    reasoning: 'User-learned preference: gentle return',
    confidence: 0.75,
    transitionType: 'gentle_return',
  },
  acknowledgment: {
    phraseType: 'acknowledgment',
    reasoning: 'User-learned preference: acknowledgment',
    confidence: 0.75,
    transitionType: 'acknowledgment',
  },
  celebration_close: {
    phraseType: 'celebration_close',
    reasoning: 'Celebration context: match energy',
    confidence: 0.85,
    transitionType: 'celebration_close',
  },
  check_in: {
    phraseType: 'check_in',
    reasoning: 'User-learned preference: check-in',
    confidence: 0.7,
    transitionType: 'check_in',
  },
  invitation: {
    phraseType: 'invitation',
    reasoning: 'User-learned preference: invitation',
    confidence: 0.75,
    transitionType: 'invitation',
  },
  dj_vibes: {
    phraseType: 'dj_vibes',
    reasoning: 'DJ vibes: offering more music with personality',
    confidence: 0.8,
    transitionType: 'dj_vibes',
  },
};

export function generateTransitionOfType(
  type: TransitionType,
  personaId: string,
  context: MusicSessionContext | null
): TransitionResult {
  if (type === 'silence') {
    return {
      shouldSpeak: false,
      reasoning: 'User-learned preference: silence',
      confidence: 0.8,
      transitionType: 'silence',
    };
  }

  if (type === 'topic_callback') {
    if (context?.topicBeforeMusic !== undefined && context.topicBeforeMusic !== '') {
      return {
        shouldSpeak: true,
        phrase: generateTopicCallback(context.topicBeforeMusic),
        reasoning: `Topic callback: ${context.topicBeforeMusic}`,
        confidence: 0.8,
        transitionType: 'topic_callback',
      };
    }
    return {
      shouldSpeak: true,
      phrase: getPersonaPhrase(personaId, 'gentle_return'),
      reasoning: 'No topic to callback — gentle return',
      confidence: 0.65,
      transitionType: 'gentle_return',
    };
  }

  const spec = SPOKEN_SPECS[type];
  if (spec !== undefined) {
    return {
      shouldSpeak: true,
      phrase: getPersonaPhrase(personaId, spec.phraseType),
      reasoning: spec.reasoning,
      confidence: spec.confidence,
      transitionType: spec.transitionType,
    };
  }

  return {
    shouldSpeak: true,
    phrase: getPersonaPhrase(personaId, 'gentle_return'),
    reasoning: 'Default: gentle return',
    confidence: 0.6,
    transitionType: 'gentle_return',
  };
}
