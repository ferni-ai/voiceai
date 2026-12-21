/**
 * Landing Page Content Cache
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Pre-generates and caches AI content to minimize API costs:
 *
 * - Daily batch generation (runs at 4am)
 * - Firestore persistence with TTL
 * - Edge cache headers for CDN caching
 * - Smart fallbacks for cache misses
 *
 * Cost optimization: ~$0.05/month instead of $$$$/month
 */

import { Firestore } from '@google-cloud/firestore';
import { createLogger } from '../../utils/safe-logger.js';
import { generatePersonalizedHero } from './ai-interactions.js';
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { getFirestoreDatabase } from '../../config/environment.js';

// ═══════════════════════════════════════════════════════════════════════════
// FIRESTORE INSTANCE (lazy initialization)
// ═══════════════════════════════════════════════════════════════════════════

let db: Firestore | null = null;
let initialized = false;

function getDb(): Firestore | null {
  if (initialized) return db;

  try {
    db = new Firestore({ databaseId: getFirestoreDatabase() });
    initialized = true;
    log.debug('Landing content cache Firestore initialized');
    return db;
  } catch (error) {
    log.warn({ error: String(error) }, 'Firestore not available for content cache');
    initialized = true;
    return null;
  }
}

const log = createLogger({ module: 'ContentCache' });

// ═══════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════

export interface CachedHero {
  id: string;
  eyebrow: string;
  headline: string;
  subhead: string;
  cta: string;
  context: {
    timeBlock: 'lateNight' | 'earlyMorning' | 'morning' | 'afternoon' | 'evening';
    visitorType: 'new' | 'returning' | 'loyal';
  };
  generatedAt: Date;
  expiresAt: Date;
}

export interface CachedMemoryStory {
  id: string;
  theme: string;
  moments: Array<{
    date: string;
    speaker: 'user' | 'ferni';
    text: string;
  }>;
  generatedAt: Date;
  expiresAt: Date;
}

export interface CachedLateNightScenario {
  id: string;
  time: string;
  thought: string;
  limits: Array<{
    who: string;
    why: string;
  }>;
  ferniResponse: string;
  generatedAt: Date;
  expiresAt: Date;
}

export interface CachedUseCaseQuote {
  id: string;
  category: string;
  quotes: string[];
  generatedAt: Date;
  expiresAt: Date;
}

// ═══════════════════════════════════════════════════════════════════════════
// CONFIGURATION
// ═══════════════════════════════════════════════════════════════════════════

const CONFIG = {
  // Firestore collections
  collections: {
    heroes: 'landing_cache_heroes',
    memoryStories: 'landing_cache_memory_stories',
    lateNightScenarios: 'landing_cache_late_night',
    useCaseQuotes: 'landing_cache_use_cases',
  },

  // TTL for different content types
  ttl: {
    heroes: 24 * 60 * 60 * 1000, // 24 hours
    memoryStories: 7 * 24 * 60 * 60 * 1000, // 7 days
    lateNightScenarios: 7 * 24 * 60 * 60 * 1000, // 7 days
    useCaseQuotes: 7 * 24 * 60 * 60 * 1000, // 7 days
  },

  // How many variations to pre-generate
  variations: {
    heroes: 15, // 5 time blocks x 3 visitor types
    memoryStories: 10,
    lateNightScenarios: 15,
    useCaseQuotes: 6, // 6 categories x 5 quotes each
  },

  // Cache control headers for CDN
  cacheHeaders: {
    heroes: 'public, max-age=3600, s-maxage=86400', // 1h browser, 24h CDN
    memoryStories: 'public, max-age=86400, s-maxage=604800', // 24h browser, 7d CDN
    lateNightScenarios: 'public, max-age=86400, s-maxage=604800',
    useCaseQuotes: 'public, max-age=86400, s-maxage=604800',
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// FALLBACK CONTENT (Always available, no API needed)
// ═══════════════════════════════════════════════════════════════════════════

// The page has never met the visitor, so no hero claims to remember them. Each
// eyebrow is the hero's tagline line, in sentence case like the page's own.
const FRIEND_TAGLINE = 'A friend who actually listens.';
const FALLBACK_HEROES: Record<string, Partial<CachedHero>> = {
  'lateNight-new': {
    eyebrow: "Can't sleep?",
    headline: "I'm here. Right now.",
    subhead: 'No waiting, no judgment. Just someone who listens.',
    cta: 'Talk to me now',
  },
  'lateNight-returning': {
    eyebrow: 'Up late again?',
    headline: 'Something on your mind?',
    subhead: "Sign in to the app and we'll pick up where we left off.",
    cta: 'Talk to me now',
  },
  'earlyMorning-new': {
    eyebrow: 'Early start?',
    headline: "I'm already up.",
    subhead: 'Start your day with someone who listens.',
    cta: 'Talk to Ferni now',
  },
  'morning-new': {
    eyebrow: FRIEND_TAGLINE,
    headline: 'Finally, someone who gets it.',
    subhead:
      'Someone who remembers what matters to you, and shows up at 2am with the same presence as noon.',
    cta: 'Talk to Ferni now',
  },
  'afternoon-new': {
    eyebrow: FRIEND_TAGLINE,
    headline: 'What if someone actually listened?',
    subhead: "Talk it through out loud. I'll remember what matters to you.",
    cta: 'Talk to Ferni now',
  },
  'evening-new': {
    eyebrow: 'Winding down?',
    headline: 'Ready to talk through the day?',
    subhead: "I'm here when everyone else is tired.",
    cta: 'Talk to Ferni now',
  },
  'afternoon-returning': {
    eyebrow: 'Welcome back.',
    headline: 'Good to see you again.',
    subhead: "Sign in to the app and we'll pick up where we left off.",
    cta: 'Talk to Ferni now',
  },
  'afternoon-loyal': {
    eyebrow: 'Welcome back.',
    headline: "Let's keep going.",
    subhead: "Sign in to the app and we'll pick up where we left off.",
    cta: 'Talk to Ferni now',
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// CACHE OPERATIONS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Get cached hero for context, or fallback
 */
export async function getCachedHero(
  timeBlock: string,
  visitorType: string
): Promise<CachedHero | null> {
  const cacheKey = `${timeBlock}-${visitorType}`;

  try {
    const db = getDb();
    if (!db) {
      log.warn('Firestore not available, using fallback');
      return createFallbackHero(cacheKey);
    }

    const doc = await db.collection(CONFIG.collections.heroes).doc(cacheKey).get();

    if (doc.exists) {
      const data = doc.data() as CachedHero;

      // Check if expired
      if (data.expiresAt && new Date(data.expiresAt) > new Date()) {
        log.debug({ cacheKey }, 'Cache hit for hero');
        return data;
      }
    }

    log.debug({ cacheKey }, 'Cache miss for hero, using fallback');
    return createFallbackHero(cacheKey);
  } catch (error) {
    log.error({ error: String(error) }, 'Error getting cached hero');
    return createFallbackHero(cacheKey);
  }
}

function createFallbackHero(cacheKey: string): CachedHero {
  const fallback = FALLBACK_HEROES[cacheKey] || FALLBACK_HEROES['afternoon-new'];
  return {
    id: cacheKey,
    eyebrow: fallback.eyebrow || FRIEND_TAGLINE,
    headline: fallback.headline || 'Finally, someone who gets it.',
    subhead: fallback.subhead || 'Someone who remembers what matters to you.',
    cta: fallback.cta || 'Talk to Ferni now',
    context: {
      timeBlock: cacheKey.split('-')[0] as CachedHero['context']['timeBlock'],
      visitorType: cacheKey.split('-')[1] as CachedHero['context']['visitorType'],
    },
    generatedAt: new Date(),
    expiresAt: new Date(Date.now() + CONFIG.ttl.heroes),
  };
}

/**
 * Get cached memory stories
 */
export async function getCachedMemoryStories(): Promise<CachedMemoryStory[]> {
  try {
    const db = getDb();
    if (!db) return [];

    const snapshot = await db
      .collection(CONFIG.collections.memoryStories)
      .where('expiresAt', '>', new Date())
      .limit(CONFIG.variations.memoryStories)
      .get();

    return snapshot.docs.map(
      (doc: FirebaseFirestore.QueryDocumentSnapshot) => doc.data() as CachedMemoryStory
    );
  } catch (error) {
    log.error({ error: String(error) }, 'Error getting cached memory stories');
    return [];
  }
}

/**
 * Get cached late night scenarios
 */
export async function getCachedLateNightScenarios(): Promise<CachedLateNightScenario[]> {
  try {
    const db = getDb();
    if (!db) return [];

    const snapshot = await db
      .collection(CONFIG.collections.lateNightScenarios)
      .where('expiresAt', '>', new Date())
      .limit(CONFIG.variations.lateNightScenarios)
      .get();

    return snapshot.docs.map(
      (doc: FirebaseFirestore.QueryDocumentSnapshot) => doc.data() as CachedLateNightScenario
    );
  } catch (error) {
    log.error({ error: String(error) }, 'Error getting cached late night scenarios');
    return [];
  }
}

/**
 * Get cached use case quotes for a category
 */
export async function getCachedUseCaseQuotes(category: string): Promise<string[]> {
  try {
    const db = getDb();
    if (!db) return [];

    const doc = await db.collection(CONFIG.collections.useCaseQuotes).doc(category).get();

    if (doc.exists) {
      const data = doc.data() as CachedUseCaseQuote;
      if (data.expiresAt && new Date(data.expiresAt) > new Date()) {
        return data.quotes;
      }
    }

    return [];
  } catch (error) {
    log.error({ error: String(error) }, 'Error getting cached use case quotes');
    return [];
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// BATCH GENERATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Generate all hero variations and cache them
 */
export async function generateAndCacheHeroes(): Promise<number> {
  const timeBlocks = ['lateNight', 'earlyMorning', 'morning', 'afternoon', 'evening'];
  const visitorTypes = ['new', 'returning', 'loyal'];

  const db = getDb();
  if (!db) {
    log.error('Firestore not available for batch generation');
    return 0;
  }

  let generated = 0;

  for (const timeBlock of timeBlocks) {
    for (const visitorType of visitorTypes) {
      try {
        const hour = timeBlockToHour(timeBlock);
        const isReturning = visitorType !== 'new';
        const visitCount = visitorType === 'loyal' ? 10 : visitorType === 'returning' ? 3 : 0;

        // Generate with Gemini
        const result = await generatePersonalizedHero({
          hour,
          isReturning,
          visitCount,
          device: 'desktop', // Default for batch generation
        });

        if (result.headline) {
          const cacheKey = `${timeBlock}-${visitorType}`;
          const cached: CachedHero = {
            id: cacheKey,
            eyebrow: result.tagline || FALLBACK_HEROES[cacheKey]?.eyebrow || FRIEND_TAGLINE,
            headline: result.headline,
            subhead: result.subhead || FALLBACK_HEROES[cacheKey]?.subhead || '',
            cta: result.ctaText || FALLBACK_HEROES[cacheKey]?.cta || "Let's talk",
            context: {
              timeBlock: timeBlock as CachedHero['context']['timeBlock'],
              visitorType: visitorType as CachedHero['context']['visitorType'],
            },
            generatedAt: new Date(),
            expiresAt: new Date(Date.now() + CONFIG.ttl.heroes),
          };

          await db
            .collection(CONFIG.collections.heroes)
            .doc(cacheKey)
            .set(cleanForFirestore(cached));
          generated++;

          log.info({ cacheKey, headline: cached.headline }, 'Cached hero variation');
        }

        // Rate limit: wait 1 second between generations
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 1000);
        });
      } catch (error) {
        log.error({ error: String(error), timeBlock, visitorType }, 'Error generating hero');
      }
    }
  }

  return generated;
}

/**
 * Run full batch generation (call from daily cron job)
 */
export async function runBatchGeneration(): Promise<{
  heroes: number;
  totalCost: string;
}> {
  log.info('Starting batch content generation...');

  const heroes = await generateAndCacheHeroes();

  // Estimate cost (Gemini Pro 1.5: ~$0.0005 per 1K tokens)
  const estimatedTokens = heroes * 500;
  const estimatedCost = ((estimatedTokens / 1000) * 0.0005).toFixed(4);

  log.info({ heroes, estimatedCost: `$${estimatedCost}` }, 'Batch generation complete');

  return {
    heroes,
    totalCost: `$${estimatedCost}`,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════════════

function timeBlockToHour(timeBlock: string): number {
  switch (timeBlock) {
    case 'lateNight':
      return 3;
    case 'earlyMorning':
      return 6;
    case 'morning':
      return 9;
    case 'afternoon':
      return 14;
    case 'evening':
      return 20;
    default:
      return 14;
  }
}

/**
 * Get cache control header for content type
 */
export function getCacheControlHeader(contentType: keyof typeof CONFIG.cacheHeaders): string {
  return CONFIG.cacheHeaders[contentType];
}

// Export config for external use
export { CONFIG as CONTENT_CACHE_CONFIG };
