/**
 * Time Context Shared Vocabulary
 *
 * Time-of-day, urgency, deadline, and seasonal terms that boost
 * time-appropriate tools in the semantic router.
 *
 * @module tools/semantic-router/vocabulary/time-vocab
 */

import { matchesAsWord } from './word-match.js';

export const TIME_VOCABULARY = {
  morning: {
    terms: ['morning', 'sunrise', 'dawn', 'wake up', 'waking up', 'first thing'],
    weight: 0.6,
    period: 'morning',
    boostDomains: ['habits', 'wellness', 'productivity'],
  },
  evening: {
    terms: ['evening', 'night', 'nighttime', 'tonight', 'sunset', 'dusk', 'before bed', 'bedtime'],
    weight: 0.6,
    period: 'evening',
    boostDomains: ['wellness', 'presence', 'reflection'],
  },
  weekend: {
    terms: ['weekend', 'saturday', 'sunday', 'day off', 'days off'],
    weight: 0.5,
    period: 'weekend',
    boostDomains: ['play', 'creativity', 'relationships'],
  },
  workday: {
    terms: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'workday', 'work day'],
    weight: 0.5,
    period: 'workday',
    boostDomains: ['productivity', 'calendar', 'communication'],
  },
  now: {
    terms: ['now', 'right now', 'immediately', 'asap', 'urgent', 'quickly', 'hurry'],
    weight: 0.8,
    period: 'immediate',
    urgency: 'high',
  },
  later: {
    terms: ['later', 'tomorrow', 'next week', 'sometime', 'eventually', 'when I have time'],
    weight: 0.4,
    period: 'future',
    urgency: 'low',
  },
  emergency: {
    terms: [
      'emergency',
      'critical',
      'life or death',
      'cant wait',
      "can't wait",
      'need it now',
      'this instant',
      'right away',
    ],
    weight: 1.0,
    period: 'immediate',
    urgency: 'critical',
  },
  deadline: {
    terms: [
      'deadline',
      'due',
      'due date',
      'by tomorrow',
      'by tonight',
      'end of day',
      'eod',
      'before',
      'must be done',
      'running out of time',
    ],
    weight: 0.75,
    period: 'deadline',
    urgency: 'high',
    boostDomains: ['productivity', 'calendar', 'tasks'],
  },
  soon: {
    terms: [
      'soon',
      'shortly',
      'in a bit',
      'in a few minutes',
      'in an hour',
      'this afternoon',
      'this morning',
      'today',
    ],
    weight: 0.6,
    period: 'near_future',
    urgency: 'medium',
  },
  seasonal: {
    terms: [
      'holiday',
      'christmas',
      'thanksgiving',
      'new years',
      'birthday',
      'anniversary',
      'summer',
      'winter',
      'spring',
      'fall',
      'season',
    ],
    weight: 0.5,
    period: 'seasonal',
    boostDomains: ['life-planning', 'calendar', 'relationships'],
  },
} as const;

export function detectTimeContext(text: string): {
  found: boolean;
  type: string;
  weight: number;
  period: string;
  urgency?: string;
  boostDomains?: readonly string[];
} | null {
  const normalized = text.toLowerCase();

  for (const [type, vocab] of Object.entries(TIME_VOCABULARY)) {
    for (const term of vocab.terms) {
      if (matchesAsWord(term, normalized)) {
        return {
          found: true,
          type,
          weight: vocab.weight,
          period: vocab.period,
          urgency: 'urgency' in vocab ? vocab.urgency : undefined,
          boostDomains: 'boostDomains' in vocab ? vocab.boostDomains : undefined,
        };
      }
    }
  }

  return null;
}
