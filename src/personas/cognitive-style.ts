/**
 * User cognitive style detection and LRU result caching.
 */

import { createHash } from 'crypto';
import { getLogger } from '../utils/safe-logger.js';

const log = getLogger();

export type UserCognitiveStyle =
  'analytical' | 'emotional' | 'practical' | 'narrative' | 'systematic' | 'intuitive' | 'unknown';

export interface CognitiveSignals {
  analyticalScore: number;
  emotionalScore: number;
  practicalScore: number;
  narrativeScore: number;
  systematicScore: number;
  intuitiveScore: number;
  totalSignals: number;
}

interface CognitiveStyleCacheEntry {
  result: {
    primary: UserCognitiveStyle;
    secondary?: UserCognitiveStyle;
    confidence: number;
    signals: CognitiveSignals;
  };
  createdAt: number;
  messageCount: number;
}

const COGNITIVE_CACHE_CONFIG = {
  maxEntries: 200,
  ttlMs: 60 * 60 * 1000,
  messageCountThreshold: 3,
};

const cognitiveStyleCache = new Map<string, CognitiveStyleCacheEntry>();
const cognitiveCacheStats = { hits: 0, misses: 0, evictions: 0 };

const STYLE_PATTERNS: Record<Exclude<UserCognitiveStyle, 'unknown'>, RegExp[]> = {
  analytical: [
    /\b(data|numbers|statistics|percent|evidence|research|study|analysis)\b/gi,
    /\b(compared to|versus|ratio|rate|average|trend)\b/gi,
    /\b(prove|evidence|logical|reason|calculate|measure)\b/gi,
    /\b(how much|how many|what percentage|specifically)\b/gi,
  ],
  emotional: [
    /\b(feel|feeling|felt|feelings|emotion|emotional)\b/gi,
    /\b(worried|scared|anxious|excited|happy|sad|frustrated|overwhelmed)\b/gi,
    /\b(heart|gut|instinct|sense|vibe)\b/gi,
    /\b(love|hate|fear|hope|afraid|joy)\b/gi,
  ],
  practical: [
    /\b(what should i|what do i|how do i|steps|action|do|doing)\b/gi,
    /\b(practical|concrete|specific|exactly|actually)\b/gi,
    /\b(result|outcome|goal|achieve|accomplish|done)\b/gi,
    /\b(next|then|after that|first|finally)\b/gi,
  ],
  narrative: [
    /\b(story|happened|remember when|back when|one time)\b/gi,
    /\b(why|meaning|purpose|matters|important because)\b/gi,
    /\b(like|as if|metaphor|imagine|picture)\b/gi,
    /\b(journey|path|chapter|life|experience)\b/gi,
  ],
  systematic: [
    /\b(step by step|process|system|order|organize|structure)\b/gi,
    /\b(first|second|third|next|then|finally|after)\b/gi,
    /\b(list|checklist|plan|schedule|timeline)\b/gi,
    /\b(method|approach|framework|procedure)\b/gi,
  ],
  intuitive: [
    /\b(sense|feel like|seems|might|maybe|perhaps|could be)\b/gi,
    /\b(big picture|overall|general|whole|connected)\b/gi,
    /\b(intuition|hunch|gut feeling|instinct)\b/gi,
    /\b(wonder|curious|what if|imagine)\b/gi,
  ],
};

function generateCognitiveStyleCacheKey(messages: string[]): string {
  const keyData = {
    first: messages[0]?.slice(0, 50) || '',
    last: messages[messages.length - 1]?.slice(0, 50) || '',
    count: messages.length,
  };
  return createHash('md5').update(JSON.stringify(keyData)).digest('hex').slice(0, 16);
}

function getCachedCognitiveStyle(
  messages: string[],
  cacheKey: string
): CognitiveStyleCacheEntry['result'] | null {
  const entry = cognitiveStyleCache.get(cacheKey);
  if (!entry) {
    cognitiveCacheStats.misses++;
    return null;
  }

  if (Date.now() - entry.createdAt > COGNITIVE_CACHE_CONFIG.ttlMs) {
    cognitiveStyleCache.delete(cacheKey);
    cognitiveCacheStats.misses++;
    return null;
  }

  if (
    Math.abs(messages.length - entry.messageCount) >= COGNITIVE_CACHE_CONFIG.messageCountThreshold
  ) {
    cognitiveStyleCache.delete(cacheKey);
    cognitiveCacheStats.misses++;
    return null;
  }

  cognitiveCacheStats.hits++;
  log.debug({ cacheKey, confidence: entry.result.confidence }, 'Cognitive style cache hit');
  return entry.result;
}

function cacheCognitiveStyle(
  cacheKey: string,
  result: CognitiveStyleCacheEntry['result'],
  messageCount: number
): void {
  if (cognitiveStyleCache.size >= COGNITIVE_CACHE_CONFIG.maxEntries) {
    const firstKey = cognitiveStyleCache.keys().next().value;
    if (firstKey) {
      cognitiveStyleCache.delete(firstKey);
      cognitiveCacheStats.evictions++;
    }
  }

  cognitiveStyleCache.set(cacheKey, {
    result,
    createdAt: Date.now(),
    messageCount,
  });
}

export function getCognitiveStyleCacheStats(): {
  size: number;
  hits: number;
  misses: number;
  evictions: number;
  hitRate: number;
} {
  const total = cognitiveCacheStats.hits + cognitiveCacheStats.misses;
  return {
    size: cognitiveStyleCache.size,
    hits: cognitiveCacheStats.hits,
    misses: cognitiveCacheStats.misses,
    evictions: cognitiveCacheStats.evictions,
    hitRate: total > 0 ? cognitiveCacheStats.hits / total : 0,
  };
}

export function clearCognitiveStyleCache(): void {
  cognitiveStyleCache.clear();
  cognitiveCacheStats.hits = 0;
  cognitiveCacheStats.misses = 0;
  cognitiveCacheStats.evictions = 0;
}

function countPatternMatches(text: string, patterns: RegExp[]): number {
  return patterns.reduce((sum, pattern) => sum + (text.match(pattern) || []).length, 0);
}

export function detectUserCognitiveStyle(messages: string[]): {
  primary: UserCognitiveStyle;
  secondary?: UserCognitiveStyle;
  confidence: number;
  signals: CognitiveSignals;
} {
  if (messages.length < 2) {
    return {
      primary: 'unknown',
      confidence: 0,
      signals: {
        analyticalScore: 0,
        emotionalScore: 0,
        practicalScore: 0,
        narrativeScore: 0,
        systematicScore: 0,
        intuitiveScore: 0,
        totalSignals: 0,
      },
    };
  }

  const cacheKey = generateCognitiveStyleCacheKey(messages);
  const cached = getCachedCognitiveStyle(messages, cacheKey);
  if (cached) return cached;

  const allText = messages.join(' ').toLowerCase();
  const analyticalScore = countPatternMatches(allText, STYLE_PATTERNS.analytical);
  const emotionalScore = countPatternMatches(allText, STYLE_PATTERNS.emotional);
  const practicalScore = countPatternMatches(allText, STYLE_PATTERNS.practical);
  const narrativeScore = countPatternMatches(allText, STYLE_PATTERNS.narrative);
  const systematicScore = countPatternMatches(allText, STYLE_PATTERNS.systematic);
  const intuitiveScore = countPatternMatches(allText, STYLE_PATTERNS.intuitive);
  const totalSignals =
    analyticalScore +
    emotionalScore +
    practicalScore +
    narrativeScore +
    systematicScore +
    intuitiveScore;

  const signals: CognitiveSignals = {
    analyticalScore,
    emotionalScore,
    practicalScore,
    narrativeScore,
    systematicScore,
    intuitiveScore,
    totalSignals,
  };

  const scores: Array<[UserCognitiveStyle, number]> = [
    ['analytical', analyticalScore],
    ['emotional', emotionalScore],
    ['practical', practicalScore],
    ['narrative', narrativeScore],
    ['systematic', systematicScore],
    ['intuitive', intuitiveScore],
  ];
  scores.sort((a, b) => b[1] - a[1]);

  const primary = scores[0][1] > 0 ? scores[0][0] : 'unknown';
  const secondary =
    scores[1][1] > 0 && scores[1][1] >= scores[0][1] * 0.5 ? scores[1][0] : undefined;
  const confidence =
    totalSignals > 0
      ? Math.min(1.0, scores[0][1] / Math.max(1, totalSignals) + messages.length * 0.05)
      : 0;

  const result = { primary, secondary, confidence, signals };
  cacheCognitiveStyle(cacheKey, result, messages.length);
  return result;
}
