/**
 * Named Entity Recognition (NER) Engine
 *
 * Production-grade NER using compromise.js (pure JS, no Python deps).
 * Extracts: people, places, organizations, dates, times, songs, and
 * Ferni life-coaching domain entities.
 *
 * Domain lexicon and extractors live in sibling `ner/*.ts` modules; this
 * module manages compromise.js initialization, orchestration, and result queries.
 *
 * @module semantic-router/advanced/ner-engine
 */

import { createLogger } from '../../../utils/safe-logger.js';
import type {
  CompromiseDoc,
  CompromiseModuleShape,
  CompromisePluginModuleShape,
  CompromiseStatic,
  NEREntity,
  NEREntityType,
  NERResult,
} from './ner/types.js';
import { addCustomPatterns } from './ner/lexicon.js';
import {
  extractActivities,
  extractEmotions,
  extractFrequencies,
  extractGoals,
  extractHabits,
  extractRelationships,
} from './ner/coaching-extractors.js';
import {
  deduplicateEntities,
  extractArtistMentions,
  extractDurations,
  extractFoodDrinks,
  extractGenres,
  extractReminders,
  extractSongMentions,
  extractWeatherConditions,
} from './ner/lifestyle-extractors.js';

export type { NEREntity, NEREntityType, NERResult } from './ner/types.js';

const log = createLogger({ module: 'SemanticRouter.NER' });

const ARG_TYPE_MAP: Record<string, NEREntityType[]> = {
  location: ['place'],
  person: ['person', 'relationship'],
  date: ['date'],
  time: ['time'],
  query: ['song', 'artist', 'person', 'place', 'album', 'playlist'],
  genre: ['genre'],
  emotion: ['emotion', 'mood'],
  activity: ['activity', 'workout'],
  relationship: ['relationship', 'person'],
  habit: ['habit', 'activity'],
  goal: ['goal'],
  frequency: ['frequency', 'duration'],
};

const POSITIVE_EMOTIONS = [
  'happy',
  'excited',
  'grateful',
  'calm',
  'content',
  'confident',
  'motivated',
  'proud',
  'relieved',
  'peaceful',
  'hopeful',
];

const NEGATIVE_EMOTIONS = [
  'stressed',
  'anxious',
  'overwhelmed',
  'sad',
  'frustrated',
  'nervous',
  'tired',
  'exhausted',
  'unmotivated',
  'lonely',
  'worried',
  'insecure',
  'depressed',
  'angry',
  'hopeless',
  'scared',
  'afraid',
  'ashamed',
  'guilty',
  'disappointed',
  'hurt',
  'heartbroken',
];

let nlp: CompromiseStatic | null = null;
let nlpDates: unknown = null;
let nlpNumbers: unknown = null;

/** Initialize the NER engine. */
export async function initializeNER(): Promise<void> {
  if (nlp) return;

  try {
    const compromiseModule = (await import('compromise')) as unknown as CompromiseModuleShape;
    const loadedNlp = compromiseModule.default;

    try {
      const datesModule =
        (await import('compromise-dates')) as unknown as CompromisePluginModuleShape;
      nlpDates = datesModule.default;
      if (nlpDates !== null && nlpDates !== undefined) {
        loadedNlp.plugin(nlpDates);
        log.debug('compromise-dates plugin loaded');
      }
    } catch (datesError) {
      log.debug(
        { error: String(datesError) },
        'compromise-dates not available, using basic date parsing'
      );
    }

    try {
      const numbersModule =
        (await import('compromise-numbers')) as unknown as CompromisePluginModuleShape;
      nlpNumbers = numbersModule.default;
      if (nlpNumbers !== null && nlpNumbers !== undefined) {
        loadedNlp.plugin(nlpNumbers);
        log.debug('compromise-numbers plugin loaded');
      }
    } catch (numbersError) {
      log.debug(
        { error: String(numbersError) },
        'compromise-numbers not available, using basic number parsing'
      );
    }

    addCustomPatterns(loadedNlp);
    nlp = loadedNlp;
    log.info('NER engine initialized with compromise.js');
  } catch (error) {
    log.error({ error: String(error) }, 'Failed to initialize NER engine');
    throw error;
  }
}

function collectCompromiseEntities(doc: CompromiseDoc): NEREntity[] {
  const entities: NEREntity[] = [];

  const pushSimple = (
    matches: ReturnType<CompromiseDoc['people']>,
    type: NEREntityType,
    confidence: number,
    normalize = false
  ): void => {
    matches.forEach((match) => {
      const matchedText = match.text();
      const { start } = match.offset();
      entities.push({
        text: matchedText,
        type,
        start,
        end: start + matchedText.length,
        confidence,
        ...(normalize ? { normalized: matchedText.toLowerCase() } : {}),
      });
    });
  };

  pushSimple(doc.people(), 'person', 0.85, true);
  pushSimple(doc.places(), 'place', 0.85, true);
  pushSimple(doc.organizations(), 'organization', 0.8);

  doc.dates().forEach((match) => {
    const matchedText = match.text();
    const { start } = match.offset();
    entities.push({
      text: matchedText,
      type: 'date',
      start,
      end: start + matchedText.length,
      confidence: 0.9,
      metadata: match.get ? { parsed: match.get('dates') } : undefined,
    });
  });

  pushSimple(doc.match('#Time'), 'time', 0.85);
  pushSimple(doc.money(), 'money', 0.95);
  pushSimple(doc.match('#Email'), 'email', 0.99);
  pushSimple(doc.phoneNumbers(), 'phone', 0.95);
  pushSimple(doc.urls(), 'url', 0.99);
  pushSimple(doc.hashTags(), 'hashtag', 0.99);

  return entities;
}

/** Extract named entities from text. */
export async function extractEntities(text: string): Promise<NERResult> {
  const startTime = performance.now();

  if (!nlp) {
    await initializeNER();
  }

  if (!nlp) {
    return {
      entities: [],
      text,
      processingTimeMs: performance.now() - startTime,
    };
  }

  const doc = nlp(text);
  const entities: NEREntity[] = [
    ...collectCompromiseEntities(doc),
    ...extractSongMentions(text),
    ...extractArtistMentions(doc),
    ...extractDurations(text),
    ...extractEmotions(text),
    ...extractHabits(text),
    ...extractGoals(text),
    ...extractRelationships(text),
    ...extractActivities(text),
    ...extractFrequencies(text),
    ...extractGenres(text),
    ...extractFoodDrinks(text),
    ...extractWeatherConditions(text),
    ...extractReminders(text),
  ];

  const deduplicated = deduplicateEntities(entities);
  const processingTimeMs = performance.now() - startTime;

  log.debug(
    {
      entityCount: deduplicated.length,
      types: [...new Set(deduplicated.map((e) => e.type))],
      processingTimeMs: processingTimeMs.toFixed(1),
    },
    'NER extraction complete'
  );

  return {
    entities: deduplicated,
    text,
    processingTimeMs,
  };
}

/** Get entities of a specific type. */
export function getEntitiesByType(result: NERResult, type: NEREntityType): NEREntity[] {
  return result.entities.filter((e) => e.type === type);
}

/** Check if text mentions a person. */
export function hasPerson(result: NERResult): boolean {
  return result.entities.some((e) => e.type === 'person');
}

/** Check if text mentions a place. */
export function hasPlace(result: NERResult): boolean {
  return result.entities.some((e) => e.type === 'place');
}

/** Check if text mentions a date/time. */
export function hasDateTime(result: NERResult): boolean {
  return result.entities.some((e) => e.type === 'date' || e.type === 'time');
}

/** Get the most likely entity for a tool argument. */
export function getEntityForArg(
  result: NERResult,
  argType:
    | 'location'
    | 'person'
    | 'date'
    | 'time'
    | 'query'
    | 'genre'
    | 'emotion'
    | 'activity'
    | 'relationship'
    | 'habit'
    | 'goal'
    | 'frequency'
): string | undefined {
  const types = ARG_TYPE_MAP[argType] ?? [];
  const matching = result.entities.filter((e) => types.includes(e.type));

  if (matching.length > 0) {
    const best = matching.reduce((a, b) => (a.confidence > b.confidence ? a : b));
    return best.text;
  }

  return undefined;
}

/** Check if text mentions an emotion. */
export function hasEmotion(result: NERResult): boolean {
  return result.entities.some((e) => e.type === 'emotion' || e.type === 'mood');
}

/** Check if text mentions a habit. */
export function hasHabit(result: NERResult): boolean {
  return result.entities.some((e) => e.type === 'habit');
}

/** Check if text mentions a goal. */
export function hasGoal(result: NERResult): boolean {
  return result.entities.some((e) => e.type === 'goal');
}

/** Check if text mentions a relationship. */
export function hasRelationship(result: NERResult): boolean {
  return result.entities.some((e) => e.type === 'relationship');
}

/** Check if text mentions an activity. */
export function hasActivity(result: NERResult): boolean {
  return result.entities.some((e) => e.type === 'activity' || e.type === 'workout');
}

/** Check if text mentions a frequency. */
export function hasFrequency(result: NERResult): boolean {
  return result.entities.some((e) => e.type === 'frequency');
}

/** Check if text mentions music (song, artist, genre, etc.). */
export function hasMusicMention(result: NERResult): boolean {
  return result.entities.some(
    (e) =>
      e.type === 'song' ||
      e.type === 'artist' ||
      e.type === 'genre' ||
      e.type === 'album' ||
      e.type === 'playlist'
  );
}

/** Get all emotions from the result. */
export function getEmotions(result: NERResult): NEREntity[] {
  return result.entities.filter((e) => e.type === 'emotion' || e.type === 'mood');
}

/** Get primary emotion (highest confidence). */
export function getPrimaryEmotion(result: NERResult): string | undefined {
  const emotions = getEmotions(result);
  if (emotions.length === 0) return undefined;

  const primary = emotions.reduce((a, b) => (a.confidence > b.confidence ? a : b));
  return primary.normalized || primary.text;
}

/** Analyze sentiment based on emotions. */
export function analyzeSentiment(result: NERResult): 'positive' | 'negative' | 'neutral' {
  const emotions = getEmotions(result);
  if (emotions.length === 0) return 'neutral';

  let positiveCount = 0;
  let negativeCount = 0;

  for (const emotion of emotions) {
    const normalized = emotion.normalized?.toLowerCase() || emotion.text.toLowerCase();
    if (POSITIVE_EMOTIONS.includes(normalized)) positiveCount++;
    if (NEGATIVE_EMOTIONS.includes(normalized)) negativeCount++;
  }

  if (positiveCount > negativeCount) return 'positive';
  if (negativeCount > positiveCount) return 'negative';
  return 'neutral';
}

/** Extract context-rich summary of entities. */
export function getEntitySummary(result: NERResult): {
  people: string[];
  places: string[];
  dates: string[];
  emotions: string[];
  activities: string[];
  goals: string[];
  relationships: string[];
  sentiment: 'positive' | 'negative' | 'neutral';
} {
  return {
    people: getEntitiesByType(result, 'person').map((e) => e.text),
    places: getEntitiesByType(result, 'place').map((e) => e.text),
    dates: getEntitiesByType(result, 'date').map((e) => e.text),
    emotions: getEmotions(result).map((e) => e.normalized || e.text),
    activities: getEntitiesByType(result, 'activity').map((e) => e.text),
    goals: getEntitiesByType(result, 'goal').map((e) => e.text),
    relationships: getEntitiesByType(result, 'relationship').map((e) => e.text),
    sentiment: analyzeSentiment(result),
  };
}

export { initializeNER as initialize };
