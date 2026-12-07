/**
 * iTunes Search API Service
 *
 * Provides free music search and 30-second preview URLs without authentication.
 * Perfect for music playback when users don't have Spotify Premium.
 *
 * API Documentation: https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/iTuneSearchAPI/
 */

import { CircuitOpenError, getCircuitBreaker } from '../../utils/circuit-breaker.js';
import { createLogger, getLogger, replyForLog } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'iTunes' });
import { isDebugEnabled } from '../../config/feature-flags.js';

// Use centralized feature flag system for debug toggle
const DEBUG_ITUNES = isDebugEnabled('itunes');

// 🐛 FIX: iTunes API returns full track duration (e.g., 3 min), but previews are always 30 seconds
// We MUST use this constant for duration, not trackTimeMillis from the API
const ITUNES_PREVIEW_DURATION_MS = 30000;

// Circuit breaker for iTunes API
// 🎯 IMPROVED: More lenient thresholds to handle transient network issues
// - 5 failures (up from 3) before opening
// - 15 second reset (down from 30) to recover faster
// - 1 success to close (down from 2) for quicker recovery
const itunesCircuitBreaker = getCircuitBreaker('itunes-api', {
  failureThreshold: 5,
  resetTimeout: 15000, // 15 seconds - recover faster
  successThreshold: 1,
});

// ============================================================================
// TYPES
// ============================================================================

export interface iTunesTrack {
  trackId: number;
  trackName: string;
  artistName: string;
  collectionName: string; // Album name
  previewUrl: string; // 30-second preview MP3 URL
  artworkUrl100: string; // Album artwork
  trackTimeMillis: number; // ⚠️ Full track duration in ms (NOT preview duration!) Preview is ~30s
  primaryGenreName: string;
  releaseDate: string;
}

export interface iTunesSearchResult {
  resultCount: number;
  results: iTunesTrack[];
  /** Set when iTunes could not be asked (timeout, error, open circuit): no results, but not a not-found. */
  unavailable?: true;
}

/** What the caller hears when the catalogue can't be reached, never a "couldn't find" (#4747). */
export const MUSIC_UNREACHABLE =
  "Music isn't reachable right now, so I couldn't get to that. Want to try again in a minute?";

const unreachable = (): iTunesSearchResult => ({ resultCount: 0, results: [], unavailable: true });

export interface MusicSearchResult {
  found: boolean;
  track?: {
    name: string;
    artist: string;
    album: string;
    previewUrl: string;
    duration: number;
    genre: string;
    artwork: string;
  };
  alternatives?: Array<{
    name: string;
    artist: string;
    previewUrl: string;
  }>;
  error?: string;
  /** The search failed rather than found nothing; error is MUSIC_UNREACHABLE. */
  unavailable?: true;
}

// ============================================================================
// ITUNES API
// ============================================================================

const ITUNES_API_BASE = 'https://itunes.apple.com';

/**
 * Search for tracks on iTunes.
 * No authentication required!
 */
export async function searchItunes(query: string, limit = 5): Promise<iTunesSearchResult> {
  const url = `${ITUNES_API_BASE}/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=${limit}`;

  // Check circuit breaker first
  if (!itunesCircuitBreaker.canRequest()) {
    log.warn(
      { query: replyForLog(query), circuitState: 'OPEN' },
      '🎵 [DIAG] iTunes circuit breaker is OPEN - skipping request! Music search will fail.'
    );
    return unreachable();
  }

  log.info(
    { query: replyForLog(query), circuitState: 'CLOSED' },
    '🎵 [DIAG] iTunes circuit breaker allows request'
  );

  if (DEBUG_ITUNES) log.debug('searchItunes called', { query, limit, url });
  log.info({ query: replyForLog(query), limit }, 'iTunes API searching');

  try {
    const data = await itunesCircuitBreaker.execute(async () => {
      if (DEBUG_ITUNES) log.debug('Making fetch request', { url });
      const response = await fetch(url, {
        signal: AbortSignal.timeout(10000), // 10 second timeout
      });

      if (DEBUG_ITUNES)
        log.debug('Response received', {
          status: response.status,
          ok: response.ok,
        });
      getLogger().info(
        { status: response.status, ok: response.ok },
        '🎵 [iTunes API] Response received'
      );

      if (!response.ok) {
        log.error({ status: response.status }, 'iTunes API HTTP error');
        throw new Error(`iTunes API error: ${response.status}`);
      }

      return (await response.json()) as iTunesSearchResult;
    });

    if (DEBUG_ITUNES)
      log.debug('Results received', {
        resultCount: data.resultCount,
        firstTrack: data.results[0]?.trackName,
        firstArtist: data.results[0]?.artistName,
        hasPreviewUrl: !!data.results[0]?.previewUrl,
        previewUrl: data.results[0]?.previewUrl?.slice(0, 80),
      });
    getLogger().info(
      {
        query: replyForLog(query),
        resultCount: data.resultCount,
        firstResult: data.results[0]?.trackName,
        hasPreview: !!data.results[0]?.previewUrl,
      },
      '🎵 [iTunes API] ✅ Search complete'
    );

    return data;
  } catch (error) {
    if (error instanceof CircuitOpenError) {
      log.debug({ query: replyForLog(query) }, 'iTunes circuit breaker opened');
      return unreachable();
    }
    log.error({ error, query: replyForLog(query), url: replyForLog(url) }, 'iTunes API exception');
    return unreachable();
  }
}

/**
 * Search for a single best match track.
 * Returns the track with preview URL, or null if not found.
 */
export async function findTrack(query: string): Promise<MusicSearchResult> {
  // 🐛 FIX: Check circuit breaker BEFORE calling searchItunes
  // If circuit is open, return a more informative error message
  if (!itunesCircuitBreaker.canRequest()) {
    log.warn(
      { query: replyForLog(query), circuitState: 'OPEN' },
      '🎵 [DIAG] iTunes circuit breaker OPEN - returning service unavailable message'
    );
    return { found: false, unavailable: true, error: MUSIC_UNREACHABLE };
  }

  const results = await searchItunes(query, 5);
  if (results.unavailable) return { found: false, unavailable: true, error: MUSIC_UNREACHABLE };

  if (results.resultCount === 0) {
    return {
      found: false,
      error: `Couldn't find "${query}" on iTunes. Try a different search?`,
    };
  }

  // Find first result with a preview URL
  const trackWithPreview = results.results.find((t) => t.previewUrl);

  if (!trackWithPreview) {
    return {
      found: false,
      error: `Found "${query}" but no preview is available.`,
    };
  }

  // Build alternatives list (other results with previews)
  const alternatives = results.results
    .filter((t) => t.previewUrl && t.trackId !== trackWithPreview.trackId)
    .slice(0, 3)
    .map((t) => ({
      name: t.trackName,
      artist: t.artistName,
      previewUrl: t.previewUrl,
    }));

  return {
    found: true,
    track: {
      name: trackWithPreview.trackName,
      artist: trackWithPreview.artistName,
      album: trackWithPreview.collectionName,
      previewUrl: trackWithPreview.previewUrl,
      // 🐛 FIX: Use preview duration (30s), NOT full track duration from API
      // trackTimeMillis is the full song length, but we only play 30-second previews
      duration: ITUNES_PREVIEW_DURATION_MS,
      genre: trackWithPreview.primaryGenreName,
      artwork: trackWithPreview.artworkUrl100,
    },
    alternatives,
  };
}

/**
 * Search for tracks by artist.
 */
export async function searchByArtist(artist: string, limit = 10): Promise<iTunesTrack[]> {
  const results = await searchItunes(artist, limit);
  return results.results.filter((t) => t.previewUrl);
}

/**
 * Search for tracks by genre/mood.
 * iTunes doesn't have a great genre search, so we use keyword combinations.
 */
export async function searchByMood(mood: string): Promise<MusicSearchResult> {
  // Map moods to search terms that work well with iTunes
  const moodQueries: Record<string, string[]> = {
    focus: ['lofi study', 'instrumental focus', 'classical piano', 'ambient study'],
    relaxing: ['relaxing piano', 'chill acoustic', 'peaceful music', 'calm instrumental'],
    energizing: ['upbeat pop', 'workout music', 'high energy', 'pump up'],
    stressed: ['calming music', 'meditation piano', 'stress relief', 'peaceful'],
    celebrating: ['celebration', 'party hits', 'happy music', 'feel good'],
    sad: ['sad songs', 'emotional ballads', 'melancholy piano'],
    romantic: ['love songs', 'romantic ballads', 'smooth jazz'],
    workout: ['workout playlist', 'gym music', 'high energy beats'],
    sleep: ['sleep music', 'lullaby', 'ambient sleep', 'peaceful night'],
  };

  const moodKey =
    Object.keys(moodQueries).find((k) => mood.toLowerCase().includes(k)) || 'relaxing';

  const queries = moodQueries[moodKey];
  const randomQuery = queries[Math.floor(Math.random() * queries.length)];

  return findTrack(randomQuery);
}

/**
 * Get popular/trending tracks (by searching common chart terms).
 */
export async function getPopularTracks(): Promise<iTunesTrack[]> {
  const results = await searchItunes('top hits 2024', 10);
  return results.results.filter((t) => t.previewUrl);
}

// ============================================================================
// HEALTH CHECK
// ============================================================================

/**
 * Check if iTunes API is reachable.
 */
export async function isItunesAvailable(): Promise<boolean> {
  try {
    const response = await fetch(`${ITUNES_API_BASE}/search?term=test&limit=1`);
    return response.ok;
  } catch {
    return false;
  }
}
