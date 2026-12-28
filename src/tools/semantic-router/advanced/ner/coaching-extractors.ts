/**
 * Life-Coaching Domain NER Extractors
 *
 * Extracts emotions, habits, goals, relationships, activities, and frequencies
 * from natural voice transcripts.
 *
 * @module semantic-router/advanced/ner/coaching-extractors
 */

import type { NEREntity } from './types.js';

const ACTIVITIES = [
  'workout',
  'exercise',
  'meditation',
  'yoga',
  'running',
  'jogging',
  'walking',
  'hiking',
  'swimming',
  'cycling',
  'biking',
  'lifting',
  'stretching',
  'pilates',
  'journaling',
  'reading',
  'writing',
  'cooking',
  'cleaning',
  'organizing',
  'studying',
  'working',
  'meeting',
  'call',
  'video call',
  'zoom',
  'shopping',
  'grocery shopping',
  'errands',
  'chores',
  'therapy',
  'appointment',
  'checkup',
  'doctor visit',
  'date night',
  'movie night',
  'game night',
  'family dinner',
  'nap',
  'rest',
  'break',
  'vacation',
  'trip',
];

/** Extract emotion mentions. */
export function extractEmotions(text: string): NEREntity[] {
  const entities: NEREntity[] = [];
  const lowerText = text.toLowerCase();

  const emotionPatterns = [
    /\b(?:i\s+)?(?:feel|feeling|am|i'm|been)\s+(?:so\s+|really\s+|very\s+|a\s+bit\s+)?(stressed|anxious|overwhelmed|happy|sad|frustrated|excited|nervous|calm|tired|exhausted|motivated|unmotivated|grateful|lonely|content|worried|confident|insecure|depressed|angry|peaceful|hopeful|hopeless|scared|afraid|proud|ashamed|guilty|embarrassed|jealous|envious|relieved|disappointed|confused|curious|bored|restless|irritated|annoyed|hurt|heartbroken)\b/gi,
    /\b(stressed out|burned out|burnt out|freaking out|breaking down|falling apart|on edge|at peace|in a good mood|in a bad mood)\b/gi,
  ];

  for (const pattern of emotionPatterns) {
    let match;
    while ((match = pattern.exec(lowerText)) !== null) {
      const emotionWord = match[1] || match[0];
      entities.push({
        text: emotionWord,
        type: 'emotion',
        start: match.index,
        end: match.index + match[0].length,
        confidence: 0.85,
        normalized: emotionWord.toLowerCase().trim(),
      });
    }
  }

  return entities;
}

/** Extract habit mentions. */
export function extractHabits(text: string): NEREntity[] {
  const entities: NEREntity[] = [];
  const lowerText = text.toLowerCase();

  const habitPatterns = [
    /\bmy\s+(\w+(?:\s+\w+)?)\s+habit\b/gi,
    /\bhabit\s+of\s+(\w+(?:ing)?(?:\s+\w+)*)\b/gi,
    /\b(morning routine|evening routine|bedtime routine|daily routine|workout routine|exercise routine|meditation practice|journaling practice|reading habit|sleep schedule|water intake|screen time|phone usage)\b/gi,
  ];

  for (const pattern of habitPatterns) {
    let match;
    while ((match = pattern.exec(lowerText)) !== null) {
      entities.push({
        text: match[1] || match[0],
        type: 'habit',
        start: match.index,
        end: match.index + match[0].length,
        confidence: 0.8,
        normalized: (match[1] || match[0]).toLowerCase().trim(),
      });
    }
  }

  return entities;
}

/** Extract goal/intention mentions. */
export function extractGoals(text: string): NEREntity[] {
  const entities: NEREntity[] = [];
  const lowerText = text.toLowerCase();

  const goalPatterns = [
    /\bi\s+(?:want|need|plan|hope|wish|intend|aim|trying)\s+to\s+(\w+(?:\s+\w+){0,5})/gi,
    /\bmy\s+goal\s+(?:is\s+)?to\s+(\w+(?:\s+\w+){0,5})/gi,
    /\b(lose weight|gain weight|build muscle|get fit|save money|pay off debt|learn \w+|quit smoking|drink less|eat healthier|sleep better|be more \w+|spend more time|spend less time|start \w+|stop \w+)\b/gi,
  ];

  for (const pattern of goalPatterns) {
    let match;
    while ((match = pattern.exec(lowerText)) !== null) {
      entities.push({
        text: match[1] || match[0],
        type: 'goal',
        start: match.index,
        end: match.index + match[0].length,
        confidence: 0.75,
        normalized: (match[1] || match[0]).toLowerCase().trim(),
      });
    }
  }

  return entities;
}

/** Extract relationship mentions. */
export function extractRelationships(text: string): NEREntity[] {
  const entities: NEREntity[] = [];
  const lowerText = text.toLowerCase();

  const relationshipPatterns = [
    /\bmy\s+(wife|husband|partner|girlfriend|boyfriend|spouse|fiancée?|ex|mom|mother|dad|father|parent|parents|sister|brother|sibling|son|daughter|child|children|kids|grandma|grandmother|grandpa|grandfather|aunt|uncle|cousin|niece|nephew|friend|best friend|boss|coworker|colleague|manager|therapist|doctor|roommate|neighbor)\b/gi,
    /\b(\w+)'s\s+(wife|husband|partner|girlfriend|boyfriend|mom|dad|sister|brother)\b/gi,
  ];

  for (const pattern of relationshipPatterns) {
    let match;
    while ((match = pattern.exec(lowerText)) !== null) {
      entities.push({
        text: match[1] || match[0],
        type: 'relationship',
        start: match.index,
        end: match.index + match[0].length,
        confidence: 0.85,
        normalized: (match[1] || match[0]).toLowerCase().trim(),
      });
    }
  }

  return entities;
}

/** Extract activity mentions. */
export function extractActivities(text: string): NEREntity[] {
  const entities: NEREntity[] = [];
  const lowerText = text.toLowerCase();

  for (const activity of ACTIVITIES) {
    const pattern = new RegExp(`\\b${activity}(?:s|ing)?\\b`, 'gi');
    let match;
    while ((match = pattern.exec(lowerText)) !== null) {
      entities.push({
        text: match[0],
        type: 'activity',
        start: match.index,
        end: match.index + match[0].length,
        confidence: 0.8,
        normalized: activity,
      });
    }
  }

  return entities;
}

/** Extract frequency/recurrence mentions. */
export function extractFrequencies(text: string): NEREntity[] {
  const entities: NEREntity[] = [];
  const lowerText = text.toLowerCase();

  const frequencyPatterns = [
    /\b(every day|daily|every morning|every evening|every night|every week|weekly|every month|monthly|twice a day|twice a week|three times a week|once a week|once a month|every other day|on weekdays|on weekends|always|never|sometimes|often|rarely|occasionally|regularly|frequently|constantly)\b/gi,
    /\b(\d+)\s+times?\s+(?:a|per)\s+(day|week|month|year)\b/gi,
  ];

  for (const pattern of frequencyPatterns) {
    let match;
    while ((match = pattern.exec(lowerText)) !== null) {
      entities.push({
        text: match[0],
        type: 'frequency',
        start: match.index,
        end: match.index + match[0].length,
        confidence: 0.9,
        normalized: match[0].toLowerCase().trim(),
      });
    }
  }

  return entities;
}
