/**
 * Shared Vocabulary System for Holistic Natural Language Understanding
 *
 * Provides domain-agnostic vocabularies that enrich semantic routing across ALL tools.
 * Instead of each domain defining keywords independently, this provides shared understanding of:
 * - Relationships (family, friends, colleagues)
 * - Emotional states (stressed, happy, anxious)
 * - Time contexts (morning, night, weekend)
 * - Life domains (work, family, health)
 * - Intent markers (help me, I want, should I)
 *
 * @module tools/semantic-router/shared-vocabulary
 */
import { saysRiskPhrase } from '../../utils/safety-whole-word.js';
import {
  buildHolisticContext,
  calculateToolBoost,
  calculateToolPenalty,
  detectIntentMarkers,
  type HolisticContext,
  INTENT_VOCABULARY,
} from './vocabulary/intent-and-scoring.js';
import { detectLifeDomain, LIFE_DOMAIN_VOCABULARY } from './vocabulary/life-domain-vocab.js';
import {
  ALL_RELATIONSHIP_TERMS,
  detectRelationshipContext,
  RELATIONSHIP_VOCABULARY,
} from './vocabulary/relationship-vocab.js';
import { detectTimeContext, TIME_VOCABULARY } from './vocabulary/time-vocab.js';
import { matchesAsWord } from './vocabulary/word-match.js';

export {
  ALL_RELATIONSHIP_TERMS,
  calculateToolBoost,
  calculateToolPenalty,
  detectIntentMarkers,
  detectLifeDomain,
  detectRelationshipContext,
  detectTimeContext,
  type HolisticContext,
  INTENT_VOCABULARY,
  LIFE_DOMAIN_VOCABULARY,
  RELATIONSHIP_VOCABULARY,
  TIME_VOCABULARY,
};

// ============================================================================
// EMOTIONAL VOCABULARY
// ============================================================================

/**
 * Emotional state terms that indicate how the user is feeling.
 * These boost wellness, support, and context-appropriate tools.
 */
export const EMOTIONAL_VOCABULARY = {
  // Positive emotions
  positive: {
    terms: [
      'happy',
      'excited',
      'grateful',
      'thankful',
      'joyful',
      'content',
      'proud',
      'confident',
      'hopeful',
      'optimistic',
      'calm',
      'peaceful',
      'energized',
      'motivated',
      'inspired',
      'accomplished',
    ],
    weight: 0.7,
    valence: 'positive',
    urgency: 'low',
  },
  // Negative - Stress/Anxiety
  stressed: {
    terms: [
      'stressed',
      'anxious',
      'worried',
      'nervous',
      'overwhelmed',
      'panicked',
      'tense',
      'on edge',
      'freaking out',
      'cant cope',
      "can't cope",
    ],
    weight: 0.85,
    valence: 'negative',
    urgency: 'medium',
    boostDomains: ['wellness', 'self-compassion', 'presence', 'crisis'],
  },
  // Negative - Sadness
  sad: {
    terms: [
      'sad',
      'depressed',
      'down',
      'blue',
      'unhappy',
      'miserable',
      'lonely',
      'isolated',
      'empty',
      'numb',
      'hopeless',
      'despair',
    ],
    weight: 0.85,
    valence: 'negative',
    urgency: 'medium',
    boostDomains: ['wellness', 'connection', 'grief', 'self-compassion'],
  },
  // Negative - Anger
  angry: {
    terms: [
      'angry',
      'mad',
      'furious',
      'frustrated',
      'annoyed',
      'irritated',
      'pissed',
      'enraged',
      'resentful',
      'bitter',
    ],
    weight: 0.8,
    valence: 'negative',
    urgency: 'medium',
    boostDomains: ['communication', 'relationships', 'anger'],
  },
  // Crisis - High urgency
  crisis: {
    terms: [
      'suicidal',
      'kill myself',
      'end it',
      'cant go on',
      "can't go on",
      'no reason to live',
      'want to die',
      'hurt myself',
      'self-harm',
      'emergency',
      'crisis',
      'urgent',
      'help me now',
    ],
    weight: 1.0,
    valence: 'crisis',
    urgency: 'critical',
    boostDomains: ['crisis', 'safety'],
  },
  // Confusion/Uncertainty
  confused: {
    terms: [
      'confused',
      'lost',
      'stuck',
      'dont know',
      "don't know",
      'uncertain',
      'unsure',
      'torn',
      'conflicted',
      'indecisive',
    ],
    weight: 0.7,
    valence: 'neutral',
    urgency: 'low',
    boostDomains: ['decisions', 'wisdom', 'meaning'],
  },
  // Burnout/Exhaustion
  exhausted: {
    terms: [
      'exhausted',
      'burnt out',
      'burnout',
      'drained',
      'tired',
      'fatigued',
      'wiped out',
      'running on empty',
      'overwhelmed',
    ],
    weight: 0.85,
    valence: 'negative',
    urgency: 'medium',
    boostDomains: ['wellness', 'habits', 'capacity-guardian'],
  },
  // Fear/Scared
  scared: {
    terms: [
      'scared',
      'afraid',
      'frightened',
      'terrified',
      'fearful',
      'dreading',
      'spooked',
      'alarmed',
      'petrified',
      'panicking',
    ],
    weight: 0.85,
    valence: 'negative',
    urgency: 'medium',
    boostDomains: ['wellness', 'self-compassion', 'safety'],
  },
  // Shame/Guilt
  ashamed: {
    terms: [
      'ashamed',
      'embarrassed',
      'guilty',
      'regret',
      'mortified',
      'humiliated',
      'self-conscious',
      'disgraceful',
      'blaming myself',
    ],
    weight: 0.8,
    valence: 'negative',
    urgency: 'medium',
    boostDomains: ['self-compassion', 'vulnerability', 'relationships'],
  },
  // Disgust
  disgusted: {
    terms: [
      'disgusted',
      'repulsed',
      'grossed out',
      'revolted',
      'sickened',
      'appalled',
      'offended',
      'turned off',
    ],
    weight: 0.7,
    valence: 'negative',
    urgency: 'low',
    boostDomains: ['communication', 'boundaries'],
  },
  // Surprise
  surprised: {
    terms: [
      'surprised',
      'shocked',
      'amazed',
      'astonished',
      'stunned',
      'blown away',
      'caught off guard',
      'unexpected',
    ],
    weight: 0.6,
    valence: 'neutral',
    urgency: 'low',
    boostDomains: ['communication'],
  },
  // Curiosity/Interest
  curious: {
    terms: [
      'curious',
      'interested',
      'fascinated',
      'intrigued',
      'wondering',
      'want to know',
      'want to learn',
      'exploring',
    ],
    weight: 0.65,
    valence: 'positive',
    urgency: 'low',
    boostDomains: ['information', 'learning', 'curiosity', 'research'],
  },
  // Boredom
  bored: {
    terms: [
      'bored',
      'boring',
      'unstimulated',
      'uninterested',
      'disengaged',
      'nothing to do',
      'monotonous',
      'dull',
      'tedious',
    ],
    weight: 0.6,
    valence: 'neutral',
    urgency: 'low',
    boostDomains: ['entertainment', 'play', 'creativity', 'curiosity'],
  },
  // Love/Affection
  loving: {
    terms: [
      'love',
      'loving',
      'affection',
      'adore',
      'cherish',
      'care deeply',
      'devoted',
      'fond',
      'smitten',
    ],
    weight: 0.75,
    valence: 'positive',
    urgency: 'low',
    boostDomains: ['relationships', 'communication', 'connection'],
  },
  // Grief/Loss
  grieving: {
    terms: [
      'grieving',
      'mourning',
      'loss',
      'lost someone',
      'passed away',
      'died',
      'death',
      'bereaved',
      'missing them',
    ],
    weight: 0.9,
    valence: 'negative',
    urgency: 'medium',
    boostDomains: ['grief', 'self-compassion', 'connection', 'wellness'],
  },
  // Jealousy/Envy
  jealous: {
    terms: [
      'jealous',
      'envious',
      'envy',
      'resentful',
      'covetous',
      'comparing myself',
      'feeling left out',
      'fomo',
    ],
    weight: 0.7,
    valence: 'negative',
    urgency: 'low',
    boostDomains: ['self-compassion', 'meaning', 'relationships'],
  },
  // Anticipation/Excitement
  anticipating: {
    terms: [
      'looking forward',
      'cant wait',
      "can't wait",
      'excited about',
      'eager',
      'anticipating',
      'counting down',
      'pumped',
    ],
    weight: 0.7,
    valence: 'positive',
    urgency: 'low',
    boostDomains: ['life-planning', 'calendar', 'habits'],
  },
} as const;

/**
 * Detect emotional state from text
 * Uses word boundary matching (matchesAsWord) to prevent false positives
 * like "blue" matching "bluegrass" or "low" matching "allow"
 */
export function detectEmotionalState(text: string): {
  found: boolean;
  type: string;
  weight: number;
  valence: string;
  urgency: string;
  boostDomains?: readonly string[];
} | null {
  const normalized = text.toLowerCase();

  // Check crisis first (highest priority)
  // Crisis terms: substring, or recall-first with SAFETY_WHOLE_WORD_SITES=on
  for (const term of EMOTIONAL_VOCABULARY.crisis.terms) {
    if (saysRiskPhrase(normalized, term.toLowerCase())) {
      return {
        found: true,
        type: 'crisis',
        weight: EMOTIONAL_VOCABULARY.crisis.weight,
        valence: EMOTIONAL_VOCABULARY.crisis.valence,
        urgency: EMOTIONAL_VOCABULARY.crisis.urgency,
        boostDomains: EMOTIONAL_VOCABULARY.crisis.boostDomains,
      };
    }
  }

  // Check other emotions - use word boundary matching to prevent false positives
  for (const [type, vocab] of Object.entries(EMOTIONAL_VOCABULARY)) {
    if (type === 'crisis') continue; // Already checked
    for (const term of vocab.terms) {
      if (matchesAsWord(term, normalized)) {
        return {
          found: true,
          type,
          weight: vocab.weight,
          valence: vocab.valence,
          urgency: vocab.urgency,
          boostDomains: 'boostDomains' in vocab ? vocab.boostDomains : undefined,
        };
      }
    }
  }

  return null;
}

/**
 * Perform holistic context analysis on user input.
 * Returns all detected context and computed domain boosts.
 */
export function analyzeHolisticContext(text: string): HolisticContext {
  return buildHolisticContext({
    relationship: detectRelationshipContext(text),
    emotion: detectEmotionalState(text),
    time: detectTimeContext(text),
    lifeDomain: detectLifeDomain(text),
    intent: detectIntentMarkers(text),
  });
}
