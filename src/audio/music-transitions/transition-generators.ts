/**
 * Context-specific music transition generators.
 * @module audio/music-transitions/transition-generators
 */

import type { MusicSessionContext } from '../music-session-context.js';
import type { TransitionResult } from '../intelligent-music-transitions.js';
import { getPersonaPhrase } from './phrase-tables.js';
import { generateTopicCallback } from './topic-callbacks.js';

export function generateEmotionalProcessingTransition(
  context: MusicSessionContext,
  personaId: string,
  relationshipStage?: string
): TransitionResult {
  const isDeepRelationship = relationshipStage === 'friend' || relationshipStage === 'close_friend';

  // Heavy emotional processing: 60% silence, 30% presence, 10% check-in
  const roll = Math.random();

  if (roll < 0.6) {
    // Most human: Just be quiet. Let them come back.
    return {
      shouldSpeak: false,
      reasoning: 'Heavy emotional moment — silence is most supportive',
      confidence: 0.85,
      transitionType: 'silence',
    };
  }

  if (roll < 0.9) {
    // Minimal presence
    const phrase = getPersonaPhrase(personaId, 'presence');
    return {
      shouldSpeak: true,
      phrase,
      reasoning: 'Emotional moment — minimal presence to show support',
      confidence: 0.75,
      transitionType: 'presence',
    };
  }

  // Only with established relationship: gentle check-in
  if (isDeepRelationship) {
    const phrase = getPersonaPhrase(personaId, 'check_in');
    return {
      shouldSpeak: true,
      phrase,
      reasoning: 'Deep relationship — gentle check-in appropriate',
      confidence: 0.7,
      transitionType: 'check_in',
    };
  }

  // Strangers/acquaintances: stay quiet
  return {
    shouldSpeak: false,
    reasoning: 'Early relationship + emotional moment — silence is safer',
    confidence: 0.8,
    transitionType: 'silence',
  };
}

export function generateCelebrationTransition(
  context: MusicSessionContext,
  personaId: string
): TransitionResult {
  // Celebrations: 20% silence (let joy linger), 80% close with energy
  if (Math.random() < 0.2) {
    return {
      shouldSpeak: false,
      reasoning: 'Let the celebratory moment linger',
      confidence: 0.7,
      transitionType: 'silence',
    };
  }

  const phrase = getPersonaPhrase(personaId, 'celebration_close');
  return {
    shouldSpeak: true,
    phrase,
    reasoning: 'Celebration — match the energy, close with enthusiasm',
    confidence: 0.85,
    transitionType: 'celebration_close',
  };
}

export function generateThinkingTransition(
  context: MusicSessionContext,
  personaId: string
): TransitionResult {
  // If we know what they were thinking about, reference it
  if (context.topicBeforeMusic) {
    const topicReference = generateTopicCallback(context.topicBeforeMusic, personaId);
    return {
      shouldSpeak: true,
      phrase: topicReference,
      reasoning: `Reference the topic they were thinking about: ${context.topicBeforeMusic}`,
      confidence: 0.8,
      transitionType: 'topic_callback',
    };
  }

  // Otherwise, gentle invitation
  const phrase = getPersonaPhrase(personaId, 'invitation');
  return {
    shouldSpeak: true,
    phrase,
    reasoning: 'Thinking music ended — open invitation to continue',
    confidence: 0.7,
    transitionType: 'invitation',
  };
}

export function generateUserRequestTransition(
  context: MusicSessionContext,
  personaId: string,
  relationshipStage?: string
): TransitionResult {
  // User requested: 20% silence, 50% DJ vibes (offer more), 30% gentle return
  // Lower silence because they actively wanted music - DJ Ferni should engage!
  const roll = Math.random();

  if (roll < 0.2) {
    return {
      shouldSpeak: false,
      reasoning: 'User-requested music — brief pause to let them breathe',
      confidence: 0.75,
      transitionType: 'silence',
    };
  }

  // 50% DJ Vibes - the user wanted music, lean into the DJ persona!
  if (roll < 0.7) {
    const phrase = getPersonaPhrase(personaId, 'dj_vibes');
    return {
      shouldSpeak: true,
      phrase,
      reasoning: 'DJ vibes - user requested music, offering more',
      confidence: 0.8,
      transitionType: 'dj_vibes',
    };
  }

  // If they were mid-thought, reference it
  if (context.wasUserMidThought && context.lastUserMessageBeforeMusic) {
    return {
      shouldSpeak: true,
      phrase: `<break time="400ms"/>So, you were saying?`,
      reasoning: 'User was mid-thought before music',
      confidence: 0.75,
      transitionType: 'gentle_return',
    };
  }

  const phrase = getPersonaPhrase(personaId, 'gentle_return');
  return {
    shouldSpeak: true,
    phrase,
    reasoning: 'Gentle return after user-requested music',
    confidence: 0.65,
    transitionType: 'gentle_return',
  };
}

export function generateGameTransition(
  context: MusicSessionContext,
  personaId: string
): TransitionResult {
  // Games handle their own flow — we stay quiet
  return {
    shouldSpeak: false,
    reasoning: 'Game music — game handler manages flow',
    confidence: 0.9,
    transitionType: 'silence',
  };
}

export function generateBackgroundTransition(
  context: MusicSessionContext,
  personaId: string,
  isLateNight?: boolean
): TransitionResult {
  // Late night: more silence, softer presence
  if (isLateNight) {
    if (Math.random() < 0.7) {
      return {
        shouldSpeak: false,
        reasoning: 'Late night — honor the quiet',
        confidence: 0.8,
        transitionType: 'silence',
      };
    }
    const phrase = getPersonaPhrase(personaId, 'presence');
    return {
      shouldSpeak: true,
      phrase,
      reasoning: 'Late night — soft presence',
      confidence: 0.7,
      transitionType: 'presence',
    };
  }

  // Regular background: 50% silence, 30% acknowledgment, 20% gentle return
  const roll = Math.random();

  // HUMANIZATION: Increased silence from 50% to 75%
  // When playing background music, let people enjoy it without constant commentary
  if (roll < 0.75) {
    return {
      shouldSpeak: false,
      reasoning: 'Background music — silence is natural',
      confidence: 0.75,
      transitionType: 'silence',
    };
  }

  // Only 15% acknowledgment (was 30%)
  if (roll < 0.9) {
    const phrase = getPersonaPhrase(personaId, 'acknowledgment');
    return {
      shouldSpeak: true,
      phrase,
      reasoning: 'Simple acknowledgment after background music',
      confidence: 0.7,
      transitionType: 'acknowledgment',
    };
  }

  // If there was a topic, reference it
  if (context.topicBeforeMusic) {
    const callback = generateTopicCallback(context.topicBeforeMusic, personaId);
    return {
      shouldSpeak: true,
      phrase: callback,
      reasoning: `Return to topic: ${context.topicBeforeMusic}`,
      confidence: 0.7,
      transitionType: 'topic_callback',
    };
  }

  const phrase = getPersonaPhrase(personaId, 'gentle_return');
  return {
    shouldSpeak: true,
    phrase,
    reasoning: 'Gentle return after background music',
    confidence: 0.65,
    transitionType: 'gentle_return',
  };
}

export function generateFallbackTransition(personaId: string): TransitionResult {
  // No context: 85% silence, 15% simple acknowledgment
  // HUMANIZATION: Increased silence from 60% to 85% - when we don't know
  // why music is playing, default to letting people enjoy it quietly
  if (Math.random() < 0.85) {
    return {
      shouldSpeak: false,
      reasoning: 'No context — defaulting to silence',
      confidence: 0.5,
      transitionType: 'silence',
    };
  }

  const phrase = getPersonaPhrase(personaId, 'acknowledgment');
  return {
    shouldSpeak: true,
    phrase,
    reasoning: 'No context — simple acknowledgment',
    confidence: 0.5,
    transitionType: 'acknowledgment',
  };
}
