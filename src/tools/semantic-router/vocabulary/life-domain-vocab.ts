/**
 * Life Domain Shared Vocabulary
 *
 * Domain terms (work, health, finance, relationships, personal growth, mental
 * health) that map utterances to relevant tool categories.
 *
 * @module tools/semantic-router/vocabulary/life-domain-vocab
 */

import { matchesAsWord } from './word-match.js';

export const LIFE_DOMAIN_VOCABULARY = {
  work: {
    terms: [
      'work',
      'job',
      'career',
      'office',
      'meeting',
      'presentation',
      'deadline',
      'project',
      'boss',
      'coworker',
      'promotion',
      'salary',
      'interview',
    ],
    weight: 0.8,
    domain: 'work',
    toolCategories: ['career', 'productivity', 'communication', 'calendar'],
  },
  health: {
    terms: [
      'health',
      'healthy',
      'doctor',
      'medical',
      'sick',
      'illness',
      'symptom',
      'medication',
      'exercise',
      'diet',
      'nutrition',
      'sleep',
      'fitness',
    ],
    weight: 0.8,
    domain: 'health',
    toolCategories: ['wellness', 'habits', 'information'],
  },
  finance: {
    terms: [
      'money',
      'budget',
      'finance',
      'financial',
      'savings',
      'debt',
      'investment',
      'stock',
      'bank',
      'credit',
      'loan',
      'mortgage',
      'retirement',
      'expense',
    ],
    weight: 0.8,
    domain: 'finance',
    toolCategories: ['finance', 'research', 'decisions'],
  },
  relationships: {
    terms: [
      'relationship',
      'dating',
      'marriage',
      'divorce',
      'family',
      'friend',
      'breakup',
      'conflict',
      'communication',
      'trust',
      'love',
    ],
    weight: 0.85,
    domain: 'relationships',
    toolCategories: ['relationships', 'communication', 'connection'],
  },
  personal_growth: {
    terms: [
      'growth',
      'self-improvement',
      'learning',
      'goal',
      'habit',
      'change',
      'purpose',
      'meaning',
      'values',
      'mindset',
      'motivation',
    ],
    weight: 0.75,
    domain: 'personal_growth',
    toolCategories: ['habits', 'meaning', 'learning', 'life-planning'],
  },
  mental_health: {
    terms: [
      'mental health',
      'therapy',
      'therapist',
      'counseling',
      'anxiety',
      'depression',
      'trauma',
      'healing',
      'coping',
      'self-care',
      'mindfulness',
    ],
    weight: 0.9,
    domain: 'mental_health',
    toolCategories: ['wellness', 'self-compassion', 'crisis', 'trauma'],
  },
} as const;

export function detectLifeDomain(text: string): {
  found: boolean;
  type: string;
  weight: number;
  domain: string;
  toolCategories: readonly string[];
} | null {
  const normalized = text.toLowerCase();

  for (const [type, vocab] of Object.entries(LIFE_DOMAIN_VOCABULARY)) {
    for (const term of vocab.terms) {
      if (matchesAsWord(term, normalized)) {
        return {
          found: true,
          type,
          weight: vocab.weight,
          domain: vocab.domain,
          toolCategories: vocab.toolCategories,
        };
      }
    }
  }

  return null;
}
