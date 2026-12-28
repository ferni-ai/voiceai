/**
 * Media, Lifestyle & Scheduling NER Extractors
 *
 * Extracts songs, artists, durations, music genres, food/drinks, weather
 * conditions, reminders, and deduplicates overlapping entities.
 *
 * @module semantic-router/advanced/ner/lifestyle-extractors
 */

import { DRINK_KEYWORDS, FOOD_KEYWORDS, MUSIC_GENRES, WEATHER_KEYWORDS } from './lexicon.js';
import type { CompromiseDoc, NEREntity } from './types.js';

/** Extract song mentions from text. */
export function extractSongMentions(text: string): NEREntity[] {
  const entities: NEREntity[] = [];

  const quotedPattern = /["']([^"']+)["']/g;
  let match;
  while ((match = quotedPattern.exec(text)) !== null) {
    entities.push({
      text: match[1],
      type: 'song',
      start: match.index + 1,
      end: match.index + match[0].length - 1,
      confidence: 0.7,
    });
  }

  const songRefPattern = /\b(that|this|the)\s+(song|track|album|playlist)\b/gi;
  while ((match = songRefPattern.exec(text)) !== null) {
    entities.push({
      text: match[0],
      type: 'song',
      start: match.index,
      end: match.index + match[0].length,
      confidence: 0.6,
      metadata: { isReference: true },
    });
  }

  return entities;
}

/** Extract artist mentions using compromise + custom patterns. */
export function extractArtistMentions(doc: CompromiseDoc): NEREntity[] {
  const entities: NEREntity[] = [];

  doc.match('by #Person+').forEach((match) => {
    const text = match.text().replace(/^by\s+/i, '');
    entities.push({
      text,
      type: 'artist',
      start: match.offset().start + 3,
      end: match.offset().start + match.text().length,
      confidence: 0.8,
    });
  });

  doc.match('from #Person+').forEach((match) => {
    const text = match.text().replace(/^from\s+/i, '');
    entities.push({
      text,
      type: 'artist',
      start: match.offset().start + 5,
      end: match.offset().start + match.text().length,
      confidence: 0.75,
    });
  });

  return entities;
}

/** Extract duration mentions. */
export function extractDurations(text: string): NEREntity[] {
  const entities: NEREntity[] = [];
  const durationPattern =
    /\b(an?\s+)?(hour|minute|second|day|week|month|year)s?|(\d+)\s*(hour|minute|second|day|week|month|year)s?\b/gi;
  let match;
  while ((match = durationPattern.exec(text)) !== null) {
    entities.push({
      text: match[0],
      type: 'duration',
      start: match.index,
      end: match.index + match[0].length,
      confidence: 0.9,
    });
  }
  return entities;
}

/** Extract music genre mentions. */
export function extractGenres(text: string): NEREntity[] {
  const entities: NEREntity[] = [];
  const lowerText = text.toLowerCase();

  for (const genre of MUSIC_GENRES) {
    const pattern = new RegExp(`\\b${genre}\\b`, 'gi');
    let match;
    while ((match = pattern.exec(lowerText)) !== null) {
      entities.push({
        text: match[0],
        type: 'genre',
        start: match.index,
        end: match.index + match[0].length,
        confidence: 0.85,
        normalized: genre.toLowerCase(),
      });
    }
  }
  return entities;
}

/** Extract food and drink mentions. */
export function extractFoodDrinks(text: string): NEREntity[] {
  const entities: NEREntity[] = [];
  const lowerText = text.toLowerCase();

  for (const food of FOOD_KEYWORDS) {
    const pattern = new RegExp(`\\b${food}s?\\b`, 'gi');
    let match;
    while ((match = pattern.exec(lowerText)) !== null) {
      entities.push({
        text: match[0],
        type: 'food',
        start: match.index,
        end: match.index + match[0].length,
        confidence: 0.8,
        normalized: food,
      });
    }
  }

  for (const drink of DRINK_KEYWORDS) {
    const pattern = new RegExp(`\\b${drink}s?\\b`, 'gi');
    let match;
    while ((match = pattern.exec(lowerText)) !== null) {
      entities.push({
        text: match[0],
        type: 'drink',
        start: match.index,
        end: match.index + match[0].length,
        confidence: 0.8,
        normalized: drink,
      });
    }
  }

  return entities;
}

/** Extract weather condition mentions. */
export function extractWeatherConditions(text: string): NEREntity[] {
  const entities: NEREntity[] = [];
  const lowerText = text.toLowerCase();

  for (const condition of WEATHER_KEYWORDS) {
    const pattern = new RegExp(`\\b${condition}(?:ing|y)?\\b`, 'gi');
    let match;
    while ((match = pattern.exec(lowerText)) !== null) {
      entities.push({
        text: match[0],
        type: 'weather_condition',
        start: match.index,
        end: match.index + match[0].length,
        confidence: 0.85,
        normalized: condition,
      });
    }
  }
  return entities;
}

/** Extract reminder mentions. */
export function extractReminders(text: string): NEREntity[] {
  const entities: NEREntity[] = [];
  const lowerText = text.toLowerCase();

  const reminderPatterns = [
    /\bremind\s+me\s+(?:to\s+)?(\w+(?:\s+\w+){0,5})/gi,
    /\bdon't\s+(?:let\s+me\s+)?forget\s+(?:to\s+)?(\w+(?:\s+\w+){0,5})/gi,
    /\bset\s+(?:a\s+)?reminder\s+(?:to\s+|for\s+)?(\w+(?:\s+\w+){0,5})/gi,
  ];

  for (const pattern of reminderPatterns) {
    let match;
    while ((match = pattern.exec(lowerText)) !== null) {
      entities.push({
        text: match[1] || match[0],
        type: 'reminder',
        start: match.index,
        end: match.index + match[0].length,
        confidence: 0.85,
        normalized: (match[1] || match[0]).toLowerCase().trim(),
      });
    }
  }
  return entities;
}

/** Deduplicate overlapping entities, preferring higher confidence. */
export function deduplicateEntities(entities: NEREntity[]): NEREntity[] {
  const sorted = [...entities].sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    return b.confidence - a.confidence;
  });

  const result: NEREntity[] = [];
  let lastEnd = -1;

  for (const entity of sorted) {
    if (entity.start < lastEnd) continue;
    result.push(entity);
    lastEnd = entity.end;
  }

  return result;
}
