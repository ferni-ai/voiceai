/**
 * Topic-aware natural callback phrases and typed transition builder.
 * @module audio/music-transitions/topic-callbacks
 */

import type { MusicSessionContext } from '../music-session-context.js';
import type { TransitionResult, TransitionType } from '../intelligent-music-transitions.js';
import { getPersonaPhrase } from './phrase-tables.js';

export function generateTopicCallback(topic: string, personaId: string): string {
  // Normalize topic
  const normalizedTopic = topic.toLowerCase();

  // Topic-specific callbacks
  const topicCallbacks: Record<string, string[]> = {
    career: [
      `<break time="400ms"/>So, the job stuff.`,
      `<break time="350ms"/>Where were we with work?`,
      `<break time="400ms"/>You were telling me about work,`,
    ],
    relationship: [
      `<break time="400ms"/>So, you were talking about them.`,
      `<break time="350ms"/>Where were we with that?`,
      `<break time="400ms"/>You were telling me,`,
    ],
    family: [
      `<break time="400ms"/>So, your family.`,
      `<break time="350ms"/>You were saying about family,`,
    ],
    health: [
      `<break time="400ms"/>So, how you've been feeling.`,
      `<break time="350ms"/>Where were we with that?`,
    ],
    money: [
      `<break time="400ms"/>So, the money stuff.`,
      `<break time="350ms"/>Where were we with finances?`,
    ],
    decision: [
      `<break time="400ms"/>So, that decision.`,
      `<break time="350ms"/>You were thinking about,`,
    ],
  };

  // Check for topic matches
  for (const [key, phrases] of Object.entries(topicCallbacks)) {
    if (normalizedTopic.includes(key)) {
      return phrases[Math.floor(Math.random() * phrases.length)];
    }
  }

  // Generic callback
  return `<break time="400ms"/>So, where were we?`;
}

/**
 * Generate a specific transition type
 */
export function generateTransitionOfType(
  type: TransitionType,
  personaId: string,
  context: MusicSessionContext | null,
  relationshipStage?: string
): TransitionResult {
  switch (type) {
    case 'silence':
      return {
        shouldSpeak: false,
        reasoning: 'User-learned preference: silence',
        confidence: 0.8,
        transitionType: 'silence',
      };

    case 'presence':
      return {
        shouldSpeak: true,
        phrase: getPersonaPhrase(personaId, 'presence'),
        reasoning: 'User-learned preference: minimal presence',
        confidence: 0.8,
        transitionType: 'presence',
      };

    case 'gentle_return':
      return {
        shouldSpeak: true,
        phrase: getPersonaPhrase(personaId, 'gentle_return'),
        reasoning: 'User-learned preference: gentle return',
        confidence: 0.75,
        transitionType: 'gentle_return',
      };

    case 'acknowledgment':
      return {
        shouldSpeak: true,
        phrase: getPersonaPhrase(personaId, 'acknowledgment'),
        reasoning: 'User-learned preference: acknowledgment',
        confidence: 0.75,
        transitionType: 'acknowledgment',
      };

    case 'celebration_close':
      return {
        shouldSpeak: true,
        phrase: getPersonaPhrase(personaId, 'celebration_close'),
        reasoning: 'Celebration context: match energy',
        confidence: 0.85,
        transitionType: 'celebration_close',
      };

    case 'topic_callback':
      if (context?.topicBeforeMusic) {
        return {
          shouldSpeak: true,
          phrase: generateTopicCallback(context.topicBeforeMusic, personaId),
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

    case 'check_in':
      return {
        shouldSpeak: true,
        phrase: getPersonaPhrase(personaId, 'check_in'),
        reasoning: 'User-learned preference: check-in',
        confidence: 0.7,
        transitionType: 'check_in',
      };

    case 'invitation':
      return {
        shouldSpeak: true,
        phrase: getPersonaPhrase(personaId, 'invitation'),
        reasoning: 'User-learned preference: invitation',
        confidence: 0.75,
        transitionType: 'invitation',
      };

    // 🎧 DJ VIBES: The DJ offers more music with personality!
    case 'dj_vibes':
      return {
        shouldSpeak: true,
        phrase: getPersonaPhrase(personaId, 'dj_vibes'),
        reasoning: 'DJ vibes: offering more music with personality',
        confidence: 0.8,
        transitionType: 'dj_vibes',
      };

    case 'persona_specific':
    default:
      return {
        shouldSpeak: true,
        phrase: getPersonaPhrase(personaId, 'gentle_return'),
        reasoning: 'Default: gentle return',
        confidence: 0.6,
        transitionType: 'gentle_return',
      };
  }
}

/**
 * Record how the user responded to a transition (eventId from getMusicTransition), to improve
 * future transitions. The caller's words only shape labels; none are kept.
 */
