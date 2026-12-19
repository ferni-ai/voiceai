/**
 * Authenticated Spotify Web API client with retry/backoff and Premium status cache.
 */

import {
  getSpotifyAccessToken,
  recordSpotifyError,
} from '../../../services/identity/spotify-auth.js';
import { getLogger } from '../../../utils/safe-logger.js';

const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';
const PREMIUM_CHECK_CACHE_TTL_MS = 5 * 60 * 1000;

let hasPremium: boolean | null = null;
let premiumCheckTimestamp = 0;

export interface SpotifyTrack {
  name: string;
  artists: Array<{ name: string }>;
  album: { name: string };
  uri: string;
  duration_ms: number;
}

export interface SpotifySearchResult {
  tracks?: {
    items: SpotifyTrack[];
  };
}

export interface SpotifyPlaybackState {
  is_playing: boolean;
  item?: SpotifyTrack;
  progress_ms?: number;
  device?: {
    name: string;
    type: string;
  };
}

export const sleep = async (ms: number): Promise<void> =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

async function getAccessToken(forceRefresh = false): Promise<string | null> {
  getLogger().info({ forceRefresh }, '🎵 Getting Spotify access token...');
  const token = await getSpotifyAccessToken(forceRefresh);

  if (!token) {
    getLogger().error('🎵 ❌ Spotify token not available - run scripts/spotify-auth.js');
    return null;
  }

  getLogger().debug('🎵 ✅ Token obtained');
  return token;
}

export async function spotifyRequest(
  endpoint: string,
  method: 'GET' | 'POST' | 'PUT' = 'GET',
  body?: Record<string, unknown>,
  options?: { maxRetries?: number; forceRefresh?: boolean }
): Promise<unknown> {
  const maxRetries = options?.maxRetries ?? 3;
  let lastError: Error | null = null;
  let forceRefreshNext = options?.forceRefresh ?? false;

  const endpointPath = endpoint.split('?')[0];
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      getLogger().info(
        { endpoint: endpointPath, method, attempt, maxRetries },
        '🎵 Spotify API request'
      );

      const token = await getAccessToken(forceRefreshNext || attempt > 1);
      if (!token) {
        getLogger().error('🎵 ❌ No token for Spotify request');
        throw new Error('Spotify not authenticated');
      }

      const response = await fetch(`${SPOTIFY_API_BASE}${endpoint}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
      });

      if (response.status === 204) {
        getLogger().info('🎵 ✅ Spotify API success (204 No Content)');
        return { success: true };
      }

      if (response.ok) {
        const data = await response.json();
        getLogger().debug(
          { dataKeys: Object.keys(data as object) },
          '🎵 Spotify API response data'
        );
        return data;
      }

      const errorText = await response.text();

      if (response.status === 401) {
        getLogger().warn({ attempt }, '🎵 Token expired, will refresh and retry');
        lastError = new Error(`Token expired: ${errorText}`);
        forceRefreshNext = true;
        continue;
      }

      if (response.status === 429) {
        const retryAfter = parseInt(response.headers.get('Retry-After') || '1', 10);
        getLogger().warn({ retryAfter, attempt }, '🎵 Rate limited, waiting...');
        await sleep(retryAfter * 1000);
        continue;
      }

      if (response.status >= 500) {
        const backoff = Math.min(1000 * Math.pow(2, attempt - 1), 8000);
        getLogger().warn(
          { status: response.status, backoff, attempt },
          '🎵 Server error, backing off...'
        );
        await sleep(backoff);
        lastError = new Error(`Server error: ${response.status}`);
        continue;
      }

      getLogger().error(
        { status: response.status, error: errorText.slice(0, 200) },
        '🎵 ❌ Spotify API error'
      );
      throw new Error(`Spotify API error: ${response.status} - ${errorText}`);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      if (lastError.message.includes('fetch') || lastError.message.includes('network')) {
        const backoff = Math.min(1000 * Math.pow(2, attempt - 1), 8000);
        getLogger().warn(
          { error: lastError.message, backoff, attempt },
          '🎵 Network error, retrying...'
        );
        await sleep(backoff);
        continue;
      }

      if (
        !lastError.message.includes('Token expired') &&
        !lastError.message.includes('Server error')
      ) {
        throw lastError;
      }
    }
  }

  const errorMessage = lastError?.message || 'Spotify request failed after retries';
  getLogger().error({ attempts: maxRetries, error: errorMessage }, '🎵 ❌ All retries exhausted');
  recordSpotifyError(errorMessage);
  throw lastError || new Error(errorMessage);
}

export async function checkPremiumStatus(): Promise<boolean> {
  if (hasPremium !== null && Date.now() - premiumCheckTimestamp < PREMIUM_CHECK_CACHE_TTL_MS) {
    return hasPremium;
  }

  try {
    const user = (await spotifyRequest('/me')) as { product?: string };
    hasPremium = user.product === 'premium';
    premiumCheckTimestamp = Date.now();

    if (!hasPremium) {
      getLogger().info(
        '🎵 Spotify account is not Premium - will use iTunes previews for in-call music'
      );
    } else {
      getLogger().info('🎵 Spotify Premium confirmed - full playback available');
    }
    return hasPremium;
  } catch (error) {
    getLogger().debug({ error }, '🎵 Could not check Premium status');
    return false;
  }
}

export function resetPremiumStatusCache(): void {
  hasPremium = null;
  premiumCheckTimestamp = 0;
}
