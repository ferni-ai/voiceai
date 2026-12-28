/**
 * Biometrics Service
 *
 * Integrates with wearable health platforms (Apple HealthKit, Google Fit, Oura, Whoop)
 * to provide superhuman awareness of user's physical state.
 *
 * OAuth config, platform fetchers, Terra provider, stress scoring, and event
 * detection live in sibling modules; this entrypoint owns in-memory user
 * state, webhook/sync orchestration, and public exports.
 *
 * @see ./types.ts - Type definitions
 * @see ./token-persistence.ts - Token storage
 * @see ./insights.ts - Insight generation
 * @module services/biometrics
 */

import { getCircuitBreaker } from '../../utils/circuit-breaker.js';
import { devStubOrUnavailable } from '../../utils/dev-stub.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  generateBiometricInsight as generateInsightFromSnapshot,
  generateSuperhumanMoment as generateSuperhumanMomentFromSnapshot,
} from './insights.js';
import { createMockSnapshot } from './mock-snapshot.js';
import {
  biometricsConfig,
  getAuthorizationUrl,
  requestOAuthTokenExchange,
  requestOAuthTokenRefresh,
} from './oauth-config.js';
import { emitBiometricEvents } from './stress-and-events.js';
import { applyTerraWebhookData, fetchTerraData } from './terra-provider.js';
import { clearPersistedTokens, loadTokens, persistTokens } from './token-persistence.js';
import type {
  BiometricEvent,
  BiometricInsight,
  BiometricPlatform,
  BiometricSnapshot,
  HRVData,
  RecoveryData,
  SleepData,
  StressLevel,
  UserBiometrics,
} from './types.js';
import { fetchGoogleFitData, fetchOuraData, fetchWhoopData } from './wearable-fetchers.js';

export * from './token-persistence.js';
export {
  generateBiometricInsight as generateInsight,
  generateSuperhumanMoment as generateSuperhumanMomentFromSnapshot,
} from './insights.js';
export { getAuthorizationUrl } from './oauth-config.js';
export type {
  ActivityData,
  BiometricEvent,
  BiometricPlatform,
  BiometricSnapshot,
  ConversationAwareness,
  HRVData,
  RecoveryData,
  SleepData,
  StressLevel,
} from './types.js';

const log = createLogger({ module: 'Biometrics' });
const userBiometrics = new Map<string, UserBiometrics>();
const terraSessionBreaker = getCircuitBreaker('terra-biometrics', {
  failureThreshold: 5,
  resetTimeout: 120_000,
  successThreshold: 2,
});

interface TerraSessionResponse {
  status: string;
  session_id: string;
  url: string;
  expires_at: string;
}

/**
 * Generate a Terra authentication session.
 * Creates a widget session URL that allows users to connect 300+ wearables
 * including Apple Health, Garmin, Samsung Health, and more.
 */
export async function generateTerraSession(
  userId: string,
  options?: {
    providers?: string[];
    language?: string;
    redirectUrl?: string;
  }
): Promise<
  | { success: true; url: string; sessionId: string; expiresAt: Date }
  | { success: false; error: string }
> {
  if (!biometricsConfig.terra.devId || !biometricsConfig.terra.apiKey) {
    return {
      success: false,
      error: 'Terra API not configured. Set TERRA_DEV_ID and TERRA_API_KEY env vars.',
    };
  }

  try {
    const redirectUrl =
      options?.redirectUrl ||
      `${process.env.APP_URL || 'https://app.ferni.ai'}/api/v1/integrations/biometrics/callback/terra`;

    const response = await terraSessionBreaker.execute(() =>
      fetch('https://api.tryterra.co/v2/auth/generateWidgetSession', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'dev-id': biometricsConfig.terra.devId,
          'x-api-key': biometricsConfig.terra.apiKey,
        },
        body: JSON.stringify({
          reference_id: userId,
          providers: options?.providers?.join(',') || undefined,
          language: options?.language || 'en',
          auth_success_redirect_url: redirectUrl,
          auth_failure_redirect_url: `${redirectUrl}?error=auth_failed`,
        }),
        signal: AbortSignal.timeout(10000),
      })
    );

    if (!response.ok) {
      const errorText = await response.text();
      log.error({ status: response.status, error: errorText }, 'Terra session generation failed');
      return { success: false, error: `Terra API error: ${response.status}` };
    }

    const data = (await response.json()) as TerraSessionResponse;

    if (data.status !== 'success' || !data.url) {
      log.error({ data }, 'Terra session generation returned unexpected response');
      return { success: false, error: 'Invalid Terra response' };
    }

    log.info({ userId, sessionId: data.session_id }, 'Terra session generated');

    return {
      success: true,
      url: data.url,
      sessionId: data.session_id,
      expiresAt: new Date(data.expires_at),
    };
  } catch (error) {
    log.error({ error: String(error) }, 'Terra session generation error');
    return { success: false, error: String(error) };
  }
}

async function ensureUserBiometrics(userId: string): Promise<UserBiometrics | null> {
  const cached = userBiometrics.get(userId);
  if (cached) return cached;

  const loaded = await loadTokens(userId);
  if (loaded) {
    userBiometrics.set(userId, loaded);
    return loaded;
  }

  return null;
}

/**
 * Handle Terra webhook callback.
 * Terra sends user data via webhooks after successful authentication.
 */
export async function handleTerraWebhook(
  webhookBody: unknown,
  signature?: string
): Promise<{ success: boolean; userId?: string; error?: string }> {
  if (biometricsConfig.terra.webhookSecret && signature) {
    const crypto = await import('crypto');
    const expectedSignature = crypto
      .createHmac('sha256', biometricsConfig.terra.webhookSecret)
      .update(JSON.stringify(webhookBody))
      .digest('hex');

    if (signature !== expectedSignature) {
      log.warn('Terra webhook signature mismatch');
      return { success: false, error: 'Invalid webhook signature' };
    }
  }

  const body = webhookBody as {
    type?: string;
    user?: { reference_id?: string; user_id?: string };
    data?: unknown[];
  };

  if (!body.type || !body.user?.reference_id) {
    log.warn({ body }, 'Invalid Terra webhook payload');
    return { success: false, error: 'Invalid webhook payload' };
  }

  const userId = body.user.reference_id;
  const terraUserId = body.user.user_id;

  log.info({ userId, terraUserId, type: body.type }, 'Terra webhook received');

  switch (body.type) {
    case 'auth':
      if (terraUserId) {
        const userBio: UserBiometrics = {
          platform: 'terra',
          accessToken: terraUserId,
          refreshToken: '',
          tokenExpiry: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
          lastSync: new Date(0),
          snapshot: null,
          history: [],
          eventCallbacks: new Set(),
        };
        userBiometrics.set(userId, userBio);
        await persistTokens(userId, userBio);
        log.info({ userId }, 'Terra user authenticated and stored');
      }
      break;

    case 'body':
    case 'activity':
    case 'daily':
    case 'sleep':
    case 'nutrition':
      if (body.data && Array.isArray(body.data)) {
        const user = await ensureUserBiometrics(userId);
        if (!user || user.platform !== 'terra') {
          log.warn({ userId, dataType: body.type }, 'Terra data webhook for unknown user');
        } else {
          applyTerraWebhookData(userId, user, body.type, body.data);
        }
      }
      break;

    case 'deauth':
      userBiometrics.delete(userId);
      log.info({ userId }, 'Terra user deauthenticated');
      break;
  }

  return { success: true, userId };
}

/** Exchange authorization code for tokens. */
export async function exchangeCodeForTokens(
  platform: BiometricPlatform,
  code: string,
  userId: string
): Promise<boolean> {
  try {
    const platformConfig = biometricsConfig[platform as keyof typeof biometricsConfig];
    if (!platformConfig || !('clientId' in platformConfig)) {
      log.error({ platform }, 'Platform not configured');
      return false;
    }

    if (platform === 'healthkit') {
      log.warn({ platform }, 'HealthKit requires native iOS app integration');
      return false;
    }

    const tokens = await requestOAuthTokenExchange(platform, code);
    if (!tokens) {
      log.warn({ platform }, 'Token exchange unavailable or failed');
      return false;
    }

    const userBio: UserBiometrics = {
      platform,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken || '',
      tokenExpiry: new Date(Date.now() + tokens.expiresIn * 1000),
      lastSync: new Date(0),
      snapshot: null,
      history: [],
      eventCallbacks: new Set(),
    };
    userBiometrics.set(userId, userBio);
    void persistTokens(userId, userBio);

    log.info({ userId, platform }, 'Biometrics connected');
    return true;
  } catch (error) {
    log.error({ error: String(error), platform }, 'Token exchange error');
    return false;
  }
}

/** Sync latest biometric data from connected platform. */
export async function syncBiometrics(userId: string): Promise<BiometricSnapshot | null> {
  const user = await ensureUserBiometrics(userId);
  if (!user) {
    log.debug({ userId }, 'No biometrics connected');
    return null;
  }

  if (user.tokenExpiry <= new Date()) {
    const refreshed = await refreshToken(userId);
    if (!refreshed) {
      log.warn({ userId }, 'Token refresh failed');
      return null;
    }
  }

  try {
    let snapshot: BiometricSnapshot;

    switch (user.platform) {
      case 'googlefit':
        snapshot = await fetchGoogleFitData(userId, user.accessToken);
        break;
      case 'oura':
        snapshot = await fetchOuraData(userId, user.accessToken);
        break;
      case 'whoop':
        snapshot = await fetchWhoopData(userId, user.accessToken);
        break;
      case 'terra':
        snapshot = await fetchTerraData(userId, user.accessToken);
        break;
      default:
        snapshot = devStubOrUnavailable(
          `Biometrics platform "${user.platform}" is not yet supported. Please configure a supported platform (Google Fit, Oura, Whoop, or Terra).`,
          () => createMockSnapshot(userId, user.platform)
        );
    }

    user.snapshot = snapshot;
    user.lastSync = new Date();
    user.history.push(snapshot);
    if (user.history.length > 168) {
      user.history.shift();
    }

    emitBiometricEvents(snapshot, user.eventCallbacks);

    log.debug({ userId, platform: user.platform }, 'Biometrics synced');
    return snapshot;
  } catch (error) {
    log.error({ error: String(error), userId }, 'Sync failed');
    return null;
  }
}

async function refreshToken(userId: string): Promise<boolean> {
  const user = userBiometrics.get(userId);
  if (!user) return false;

  log.debug({ userId, platform: user.platform }, 'Refreshing OAuth token');

  try {
    const platformConfig = biometricsConfig[user.platform as keyof typeof biometricsConfig];
    if (!platformConfig || !('clientId' in platformConfig)) {
      log.error({ platform: user.platform }, 'Platform not configured for refresh');
      return false;
    }

    const tokens = await requestOAuthTokenRefresh(user.platform, user.refreshToken);
    if (!tokens) {
      log.warn({ platform: user.platform }, 'Token refresh not supported or failed');
      return false;
    }

    user.accessToken = tokens.accessToken;
    if (tokens.refreshToken) {
      user.refreshToken = tokens.refreshToken;
    }
    user.tokenExpiry = new Date(Date.now() + tokens.expiresIn * 1000);
    void persistTokens(userId, user);

    log.info({ userId, platform: user.platform }, 'OAuth token refreshed');
    return true;
  } catch (error) {
    log.error({ error: String(error), userId, platform: user.platform }, 'Token refresh error');
    return false;
  }
}

export function getCurrentBiometrics(userId: string): BiometricSnapshot | null {
  return userBiometrics.get(userId)?.snapshot ?? null;
}

export function getStressLevel(userId: string): StressLevel {
  return userBiometrics.get(userId)?.snapshot?.stressLevel ?? 'unknown';
}

export function getCurrentHRV(userId: string): HRVData | null {
  return userBiometrics.get(userId)?.snapshot?.hrv ?? null;
}

export function getSleepQuality(userId: string): SleepData | null {
  return userBiometrics.get(userId)?.snapshot?.sleep ?? null;
}

export function getRecoveryStatus(userId: string): RecoveryData | null {
  return userBiometrics.get(userId)?.snapshot?.recovery ?? null;
}

export function subscribeToEvents(
  userId: string,
  callback: (event: BiometricEvent) => void
): () => void {
  const user = userBiometrics.get(userId);
  if (!user) {
    log.warn({ userId }, 'Cannot subscribe - no biometrics connected');
    return () => {};
  }

  user.eventCallbacks.add(callback);
  return () => user.eventCallbacks.delete(callback);
}

function hasBiometricsConnected(userId: string): boolean {
  return userBiometrics.has(userId);
}

export async function hasBiometricsConnectedAsync(userId: string): Promise<boolean> {
  const user = await ensureUserBiometrics(userId);
  return user !== null;
}

export function getConnectedPlatform(userId: string): BiometricPlatform | null {
  return userBiometrics.get(userId)?.platform ?? null;
}

export async function getConnectedPlatformAsync(userId: string): Promise<BiometricPlatform | null> {
  const user = await ensureUserBiometrics(userId);
  return user?.platform ?? null;
}

export function disconnectBiometrics(userId: string): void {
  userBiometrics.delete(userId);
  void clearPersistedTokens(userId);
  log.info({ userId }, 'Biometrics disconnected');
}

function generateBiometricInsight(userId: string): BiometricInsight | null {
  const snapshot = getCurrentBiometrics(userId);
  return generateInsightFromSnapshot(snapshot);
}

function generateSuperhumanMoment(userId: string): string | null {
  const snapshot = getCurrentBiometrics(userId);
  return generateSuperhumanMomentFromSnapshot(snapshot);
}

export default {
  getAuthorizationUrl,
  exchangeCodeForTokens,
  syncBiometrics,
  getCurrentBiometrics,
  getStressLevel,
  getCurrentHRV,
  getSleepQuality,
  getRecoveryStatus,
  subscribeToEvents,
  hasBiometricsConnected,
  hasBiometricsConnectedAsync,
  getConnectedPlatform,
  getConnectedPlatformAsync,
  disconnectBiometrics,
  generateBiometricInsight,
  generateSuperhumanMoment,
};
