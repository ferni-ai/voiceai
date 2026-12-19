/**
 * NER Engine Type Declarations
 *
 * Domain entity types, result shapes, and compromise.js structural typings.
 *
 * @module semantic-router/advanced/ner/types
 */

interface CompromiseMatch {
  forEach: (
    callback: (match: {
      text: () => string;
      offset: () => { start: number };
      get?: (key: string) => unknown;
    }) => void
  ) => void;
}

export interface CompromiseDoc {
  people: () => CompromiseMatch;
  places: () => CompromiseMatch;
  organizations: () => CompromiseMatch;
  dates: () => CompromiseMatch;
  money: () => CompromiseMatch;
  phoneNumbers: () => CompromiseMatch;
  urls: () => CompromiseMatch;
  hashTags: () => CompromiseMatch;
  match: (pattern: string) => CompromiseMatch;
}

export interface CompromiseStatic {
  (text: string): CompromiseDoc;
  extend: (
    fn: (Doc: unknown, world: { addWords: (words: Record<string, string>) => void }) => void
  ) => void;
  plugin: (plugin: unknown) => void;
}

export interface CompromiseModuleShape {
  default: CompromiseStatic;
}

export interface CompromisePluginModuleShape {
  default: unknown;
}

export type NEREntityType =
  // Core entities
  | 'person'
  | 'place'
  | 'organization'
  | 'date'
  | 'time'
  | 'duration'
  | 'money'
  | 'quantity'
  // Music & Entertainment
  | 'song'
  | 'artist'
  | 'album'
  | 'genre'
  | 'playlist'
  // Communication
  | 'email'
  | 'phone'
  | 'url'
  | 'hashtag'
  // Life Coaching (Ferni-specific)
  | 'emotion'
  | 'mood'
  | 'habit'
  | 'goal'
  | 'relationship'
  | 'activity'
  | 'frequency'
  // Events & Scheduling
  | 'event'
  | 'meeting'
  | 'reminder'
  // Lifestyle
  | 'food'
  | 'drink'
  | 'weather_condition'
  | 'workout'
  // Catch-all
  | 'unknown';

export interface NEREntity {
  text: string;
  type: NEREntityType;
  start: number;
  end: number;
  confidence: number;
  normalized?: string;
  metadata?: Record<string, unknown>;
}

export interface NERResult {
  entities: NEREntity[];
  text: string;
  processingTimeMs: number;
}
