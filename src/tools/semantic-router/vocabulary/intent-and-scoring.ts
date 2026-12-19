/**
 * Intent Marker Shared Vocabulary & Holistic Boost Scoring
 *
 * Intent markers (help, decide, plan, understand, action, reflect) plus
 * holistic context aggregation and tool boost/penalty scoring.
 *
 * @module tools/semantic-router/vocabulary/intent-and-scoring
 */

import type { detectLifeDomain } from './life-domain-vocab.js';
import type { detectRelationshipContext } from './relationship-vocab.js';
import type { detectTimeContext } from './time-vocab.js';
import { matchesAsWord } from './word-match.js';

export const INTENT_VOCABULARY = {
  help: {
    terms: ['help me', 'help with', 'i need help', 'can you help', 'assist me', 'support me'],
    weight: 0.7,
    intent: 'help',
    mood: 'request',
  },
  decide: {
    terms: [
      'should i',
      'what should',
      'help me decide',
      'torn between',
      'cant decide',
      "can't decide",
      'which one',
      'better option',
      'pros and cons',
    ],
    weight: 0.8,
    intent: 'decide',
    mood: 'question',
    boostDomains: ['decisions', 'wisdom'],
  },
  plan: {
    terms: [
      'plan',
      'planning',
      'schedule',
      'organize',
      'prepare',
      'set up',
      'get ready',
      'make a plan',
      'strategy',
    ],
    weight: 0.75,
    intent: 'plan',
    mood: 'request',
    boostDomains: ['life-planning', 'calendar', 'productivity'],
  },
  understand: {
    terms: [
      'why',
      'how come',
      'what does',
      'explain',
      'understand',
      'tell me about',
      'what is',
      'how does',
      'learn about',
    ],
    weight: 0.6,
    intent: 'understand',
    mood: 'question',
    boostDomains: ['information', 'wisdom', 'research'],
  },
  action: {
    terms: [
      'do',
      'start',
      'begin',
      'make',
      'create',
      'send',
      'call',
      'text',
      'play',
      'stop',
      'pause',
      'set',
      'add',
      'remove',
      'delete',
    ],
    weight: 0.9,
    intent: 'action',
    mood: 'command',
  },
  reflect: {
    terms: [
      'think about',
      'reflect on',
      'process',
      'work through',
      'figure out',
      'make sense of',
      'come to terms',
      'understand myself',
    ],
    weight: 0.7,
    intent: 'reflect',
    mood: 'request',
    boostDomains: ['wisdom', 'meaning', 'self-compassion'],
  },
} as const;

export function detectIntentMarkers(text: string): {
  found: boolean;
  type: string;
  weight: number;
  intent: string;
  mood: string;
  boostDomains?: readonly string[];
} | null {
  const normalized = text.toLowerCase();

  for (const [type, vocab] of Object.entries(INTENT_VOCABULARY)) {
    for (const term of vocab.terms) {
      if (matchesAsWord(term, normalized)) {
        return {
          found: true,
          type,
          weight: vocab.weight,
          intent: vocab.intent,
          mood: vocab.mood,
          boostDomains: 'boostDomains' in vocab ? vocab.boostDomains : undefined,
        };
      }
    }
  }

  return null;
}

export interface DetectedEmotionSignal {
  found: boolean;
  type: string;
  weight: number;
  valence: string;
  urgency: string;
  boostDomains?: readonly string[];
}

export interface HolisticContext {
  relationship: ReturnType<typeof detectRelationshipContext>;
  emotion: DetectedEmotionSignal | null;
  time: ReturnType<typeof detectTimeContext>;
  lifeDomain: ReturnType<typeof detectLifeDomain>;
  intent: ReturnType<typeof detectIntentMarkers>;
  domainBoosts: Map<string, number>;
  overallUrgency: 'low' | 'medium' | 'high' | 'critical';
  sentiment: 'positive' | 'neutral' | 'negative' | 'crisis';
}

export function buildHolisticContext(signals: {
  relationship: ReturnType<typeof detectRelationshipContext>;
  emotion: DetectedEmotionSignal | null;
  time: ReturnType<typeof detectTimeContext>;
  lifeDomain: ReturnType<typeof detectLifeDomain>;
  intent: ReturnType<typeof detectIntentMarkers>;
}): HolisticContext {
  const { relationship, emotion, time, lifeDomain, intent } = signals;
  const domainBoosts = new Map<string, number>();

  if (emotion?.boostDomains) {
    for (const domain of emotion.boostDomains) {
      domainBoosts.set(domain, (domainBoosts.get(domain) || 0) + emotion.weight * 0.3);
    }
  }

  if (time?.boostDomains) {
    for (const domain of time.boostDomains) {
      domainBoosts.set(domain, (domainBoosts.get(domain) || 0) + time.weight * 0.2);
    }
  }

  if (lifeDomain?.toolCategories) {
    for (const category of lifeDomain.toolCategories) {
      domainBoosts.set(category, (domainBoosts.get(category) || 0) + lifeDomain.weight * 0.25);
    }
  }

  if (intent?.boostDomains) {
    for (const domain of intent.boostDomains) {
      domainBoosts.set(domain, (domainBoosts.get(domain) || 0) + intent.weight * 0.2);
    }
  }

  if (relationship && relationship.sentiment === 'personal') {
    domainBoosts.set('relationships', (domainBoosts.get('relationships') || 0) + 0.2);
    domainBoosts.set('communication', (domainBoosts.get('communication') || 0) + 0.15);
  }

  let overallUrgency: 'low' | 'medium' | 'high' | 'critical' = 'low';
  if (emotion?.urgency === 'critical') overallUrgency = 'critical';
  else if (emotion?.urgency === 'medium' || time?.urgency === 'high') overallUrgency = 'medium';

  let sentiment: 'positive' | 'neutral' | 'negative' | 'crisis' = 'neutral';
  if (emotion?.valence === 'crisis') sentiment = 'crisis';
  else if (emotion?.valence === 'negative') sentiment = 'negative';
  else if (emotion?.valence === 'positive') sentiment = 'positive';

  return {
    relationship,
    emotion,
    time,
    lifeDomain,
    intent,
    domainBoosts,
    overallUrgency,
    sentiment,
  };
}

export function calculateToolBoost(
  toolId: string,
  toolCategory: string,
  holisticContext: HolisticContext
): number {
  let boost = holisticContext.domainBoosts.get(toolCategory) || 0;

  if (holisticContext.relationship && toolCategory === 'telephony') {
    if (holisticContext.relationship.sentiment === 'personal') {
      if (toolId.includes('converse') || toolId.includes('talk') || toolId.includes('chat')) {
        boost += 0.3;
      }
    } else if (holisticContext.relationship.sentiment === 'transactional') {
      if (toolId.includes('call') && !toolId.includes('converse')) {
        boost += 0.2;
      }
    }
  }

  if (holisticContext.sentiment === 'crisis') {
    if (toolCategory === 'crisis' || toolCategory === 'safety') {
      boost += 0.5;
    }
  }

  return boost;
}

export function calculateToolPenalty(
  toolId: string,
  toolCategory: string,
  holisticContext: HolisticContext
): number {
  let penalty = 0;

  if (holisticContext.relationship?.sentiment === 'personal' && toolCategory === 'telephony') {
    if (!toolId.includes('converse') && toolId.includes('call')) {
      penalty += 0.25;
    }
  }

  if (holisticContext.sentiment === 'negative' && toolCategory === 'entertainment') {
    penalty += 0.1;
  }

  return penalty;
}
